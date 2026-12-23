import anyio
from mcp.server.lowlevel import Server
from mcp.server.streamable_http import StreamableHTTPServerTransport
from mcp.types import Tool
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from .commerce import TOOLS, run
from .store import load

definitions = [
    Tool(
        name=name,
        description=desc,
        inputSchema=inp.model_json_schema(),
        outputSchema=out.model_json_schema(),
    )
    for name, (inp, out, desc) in TOOLS.items()
]


def registry(account, *, defer=False):
    server = Server("twiggy", version="2.0")

    @server.list_tools()
    async def list_tools():
        return definitions

    @server.call_tool()
    async def invoke(name, arguments):
        result = run(account.state, name, arguments)
        data = TOOLS[name][1].model_validate(result).model_dump()
        if not defer:
            await run_in_threadpool(account.save)
        return data

    return server


def bearer(headers):
    scheme, _, token = headers.get("authorization", "").partition(" ")
    return token if scheme.lower() == "bearer" and len(token) == 64 else ""


class Remote:
    async def __call__(self, scope, receive, send):
        from starlette.datastructures import Headers

        token = bearer(Headers(scope=scope))
        account = token and await run_in_threadpool(load, token)
        if not account:
            return await JSONResponse(
                {"error": "Invalid token"}, 401, headers={"WWW-Authenticate": "Bearer"}
            )(scope, receive, send)
        server = registry(account)
        transport = StreamableHTTPServerTransport(None, is_json_response_enabled=True)
        async with transport.connect() as streams:
            async with anyio.create_task_group() as group:

                async def serve():
                    await server.run(
                        *streams, server.create_initialization_options(), stateless=True
                    )

                group.start_soon(serve)
                try:
                    await transport.handle_request(scope, receive, send)
                finally:
                    group.cancel_scope.cancel()
