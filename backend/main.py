import asyncio
import json
import logging
import os
import time
from collections import defaultdict, deque

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, EmailStr, Field, ValidationError
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse, StreamingResponse
from starlette.routing import Route

from . import store
from .agent import chat, gateway_token
from .commerce import (
    TOOLS,
    Model,
    Problem,
    Profile,
    check,
    current,
    dishes,
    key,
    now,
    restaurants,
    run,
    safe,
    visible,
)
from .tools import Remote, bearer

app = FastAPI(title="Twiggy Genie", docs_url="/api/docs", openapi_url="/api/schema")
app.router.routes.append(Route("/mcp", Remote(), methods=["POST"]))


@app.exception_handler(store.StoreUnavailable)
def unavailable(_, exc):
    return JSONResponse({"error": str(exc)}, 503)


@app.exception_handler(Problem)
def bad(_, e):
    return JSONResponse({"error": str(e)}, 400)


@app.exception_handler(ValidationError)
@app.exception_handler(RequestValidationError)
def invalid(_, e):
    err = e.errors()[0]
    return JSONResponse(
        {"error": ".".join(map(str, err["loc"])) + " · " + err["msg"]}, 422
    )


def auth(req: Request):
    token = bearer(req.headers)
    row = token and store.load(token)
    if not row:
        raise HTTPException(401, "Please sign in again.")
    return row


attempts = defaultdict(deque)


async def throttle(req: Request):
    bucket = attempts[req.client.host if req.client else "local"]
    t = time.monotonic()
    while bucket and bucket[0] < t - 60:
        bucket.popleft()
    if len(bucket) >= 120:
        raise HTTPException(429, "Try again shortly.")
    bucket.append(t)


class Login(Model):
    email: EmailStr
    password: str = Field(min_length=10, max_length=150)


class Signup(Profile, Login):
    address: str = Field(min_length=1)


class Chat(BaseModel):
    voice_session: str | None = Field(None, pattern=r"^[a-zA-Z0-9-]{16,64}$")
    message: str = Field(min_length=1, max_length=600)


@app.get("/health")
def health():
    store.initialize()
    with store.database() as query:
        query("SELECT 1 FROM genie_users LIMIT 1").fetchone()
    return {"ok": True}


@app.post("/api/eval/token", dependencies=[Depends(throttle)])
def token(body: Profile):
    return store.session(body.model_dump())


@app.post("/api/signup", dependencies=[Depends(throttle)])
def signup(body: Signup):
    return store.session(
        body.model_dump(exclude={"email", "password"}),
        body.email.lower(),
        body.password,
    )


@app.post("/api/login", dependencies=[Depends(throttle)])
def login(body: Login):
    return store.session(None, body.email.lower(), body.password)


account_dependency = Depends(auth)


@app.post("/api/logout")
def logout(req: Request, row=account_dependency):
    store.logout(bearer(req.headers))
    return {"ok": True}


@app.get("/api/me")
def me(req: Request, row=account_dependency):
    s = row.state
    return {
        "profile": s["profile"],
        "cart": run(s, "view_cart", {}),
        "orders": [current(o, now()) for o in s["orders"][:10]],
        "sharing": bool(s.get("group")),
        "model": "Gemini"
        if os.getenv("GEMINI_API_KEY")
        or gateway_token(req.headers.get("x-vercel-oidc-token"))
        else "Local",
    }


@app.put("/api/profile")
def profile(body: Profile, row=account_dependency):
    row.state.update(
        profile=body.model_dump(),
        preview=None,
        items={},
        pending=None,
        constraints={},
        group=None,
    )
    row.save()
    return row.state["profile"]


@app.post("/api/reset")
def reset(row=account_dependency):
    row.state.update(preview=None, pending=None)
    row.save()
    return {"ok": True}


@app.post("/api/share")
def share(row=account_dependency):
    code = key()
    row.state["group"] = store.digest(code)
    row.save()
    return {"code": code}


@app.delete("/api/share")
def revoke(row=account_dependency):
    row.state["group"] = None
    row.save()
    return {"ok": True}


class Contribution(Model):
    code: str = Field(min_length=64, max_length=64)
    dish_id: str
    quantity: int = Field(ge=1, le=10)


@app.post("/api/contribute")
def contribute(body: Contribution, row=account_dependency):
    owner = store.load(body.code, True)
    check(owner and owner.uid != row.uid, "Invite invalid, expired or owned by you.")
    d = dishes.get(body.dish_id)
    p = row.state["profile"]
    check(
        d and visible(p, d["restaurant_id"]) and safe(d, p["diet"], p["allergens"]),
        "Blocked by your profile.",
    )
    check(
        restaurants[d["restaurant_id"]]["city"] == p["city"],
        "Use the same city as your host.",
    )
    cart = run(owner.state, "add_to_cart", body.model_dump(exclude={"code"}))
    check(
        cart["total"] <= min(2000, owner.state["profile"]["budget"]),
        "Ask the host to add items above their budget.",
    )
    owner.save()
    return {"added": d["name"]}


def event(data):
    return "data: " + json.dumps(data, ensure_ascii=False) + "\n\n"


def stream(generator):
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"},
    )


@app.get("/api/events")
async def events(req: Request, row=account_dependency):
    async def generate():
        last = None
        for i in range(10):
            fresh = await run_in_threadpool(store.load, bearer(req.headers))
            if not fresh:
                return
            s = fresh.state
            o = current(s["orders"][0], now()) if s["orders"] else {}
            change = {
                "status": o.get("status"),
                "order_id": o.get("order_id"),
                "revision": fresh.rev,
                "cart": run(s, "view_cart", {}),
            }
            if last != change:
                yield event(change)
            last = change
            await asyncio.sleep(2)

    return stream(generate())


@app.post("/api/chat", dependencies=[Depends(throttle)])
async def converse(req: Request, body: Chat, row=account_dependency):
    async def generate():
        queue = asyncio.Queue()

        async def reply():
            try:
                answer = await chat(
                    row,
                    body.message,
                    queue.put_nowait,
                    req.headers.get("x-vercel-oidc-token"),
                    voice_session=body.voice_session,
                )
                await run_in_threadpool(row.save)
                pending = row.state.get("pending") or {}
                if (
                    body.voice_session
                    and pending.get("voice_session") != body.voice_session
                ):
                    pending = {}
                # Send display fields only, never an internal confirmation ID.
                if "picks" in pending:
                    await queue.put(
                        {
                            "choices": [dishes[k]["name"] for k in pending["picks"]],
                            "meals": [
                                {
                                    "name": dishes[k]["name"],
                                    "restaurant": restaurants[
                                        dishes[k]["restaurant_id"]
                                    ]["name"],
                                    "total": dishes[k]["price"] * pending["quantity"],
                                    "minutes": pending.get("eta", {}).get(k),
                                    "rating": dishes[k]["rating"],
                                    "spice": dishes[k]["spice_level"],
                                }
                                for k in pending["picks"]
                            ],
                            "more": pending.get("offset", 0) + len(pending["picks"])
                            < len(pending.get("pool", [])),
                        }
                    )
                elif "offer" in pending:
                    await queue.put({"decision": "add"})
                elif "id" in pending:
                    await queue.put(
                        {
                            "decision": "confirm"
                            if pending["again"]
                            else "review"
                            if pending["extra"]
                            else "place"
                        }
                    )
                for word in answer.split(" "):
                    await queue.put({"delta": word + " "})
                    if not os.getenv("TWIGGY_TEST"):
                        await asyncio.sleep(0.018)
            except Problem as e:
                await queue.put({"error": str(e)})
            except Exception:
                logging.getLogger(__name__).exception("Chat failed")
                await queue.put({"error": "Request interrupted. Review your cart."})
            finally:
                await queue.put(None)

        task = asyncio.create_task(reply())
        try:
            while (part := await queue.get()) is not None:
                yield event(part)
        finally:
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    return stream(generate())


def endpoint(name):
    def invoke(body, row=account_dependency):
        result = run(row.state, name, body.model_dump())
        row.save()
        return result

    invoke.__annotations__ = {"body": TOOLS[name][0]}
    return invoke


for name, (_, output, desc) in TOOLS.items():
    app.add_api_route(
        "/api/" + name,
        endpoint(name),
        name=name,
        description=desc,
        response_model=output,
        methods=["POST"],
    )


@app.exception_handler(HTTPException)
def http_error(_, e):
    return JSONResponse({"error": e.detail}, e.status_code, headers=e.headers)
