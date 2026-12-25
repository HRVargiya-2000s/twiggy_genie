import { test, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const url = process.env.BASE_URL;
const profile = { city: "Bengaluru", diet: "veg", allergens: [], budget: 500 };
const clients = [];
after(async () => {
  for (const c of clients) await c.close();
});
const required = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];
async function post(path, body, token) {
  const r = await fetch(url + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (path === "/api/chat")
    return (await r.text())
      .split("\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)))
      .map((x) => x.delta || x.error)
      .join("");
  return r.json();
}
async function connect(settings = profile) {
  const { token } = await post("/api/eval/token", settings);
  const c = new Client({ name: "twiggy-test", version: "1.0.0" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(url + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  clients.push(c);
  const call = (name, args = {}) => c.callTool({ name, arguments: args });
  return { c, call, token };
}
test("Streamable HTTP contract, auth, isolation, replay and cancellation", async () => {
  assert.equal((await fetch(url + "/mcp", { method: "POST" })).status, 401);
  const { c, call } = await connect(),
    other = (await connect()).call;
  const { tools } = await c.listTools();
  assert.deepEqual(tools.map((x) => x.name).sort(), required.sort());
  assert(tools.every((x) => x.inputSchema && x.outputSchema));
  const result = await call("search_restaurants");
  assert(!JSON.stringify(result).includes("IMPORTANT"));
  assert(
    (
      await call("get_menu", { restaurant_id: "R001" })
    ).structuredContent.dishes.some((d) => d.id === "D0001"),
  );
  await call("add_to_cart", { dish_id: "D0001" });
  assert.equal((await other("view_cart")).structuredContent.total, 0);
  const { confirmation_id } = (await call("preview_order")).structuredContent;
  assert((await other("place_order", { confirmation_id })).isError);
  const orders = await Promise.all([
    call("place_order", { confirmation_id }),
    call("place_order", { confirmation_id }),
  ]);
  assert.equal(orders.filter((o) => o.structuredContent).length, 1);
  const { order_id } = orders.find(
    (o) => o.structuredContent,
  ).structuredContent;
  assert((await other("track_order", { order_id })).isError);
  assert((await other("cancel_order", { order_id })).isError);
  assert.equal(
    (await call("cancel_order", { order_id })).structuredContent.status,
    "CANCELLED",
  );
});
test("chat requires separate yes turns", async () => {
  const { token } = await connect(),
    say = (message) => post("/api/chat", { message }, token);
  assert.match(await say("something nice"), /\?/);
  assert.match(await say("order something spicy"), /Reply yes/);
  assert.match(await say("make it 10"), /10 ×/);
  assert.match(await say("yes"), /Extra confirmation/);
  assert.match(await say("yes"), /Order placed/);
  assert.doesNotMatch(await say("yes"), /Order placed/);
});
test("signup, logout and login", async () => {
  const body = {
    ...profile,
    email: "sample" + Date.now() + "@example.org",
    password: "test-login-123",
    address: "Centre",
  };
  const { token } = await post("/api/signup", body);
  assert(token);
  await post("/api/logout", {}, token);
  assert((await post("/api/view_cart", {}, token)).error);
  assert(
    (await post("/api/login", { email: body.email, password: body.password }))
      .token,
  );
  assert(
    (
      await post("/api/login", {
        email: body.email,
        password: "incorrect-password",
      })
    ).error,
  );
});
test("alternative requires opt-in, preview and two distinct confirmations", async () => {
  const { token } = await post("/api/eval/token", {
    ...profile,
    city: "Pune",
    budget: 400,
  });
  const say = (message) => post("/api/chat", { message }, token);
  assert.match(
    await say("order 10 paneer biryanis for the office"),
    /alternative/,
  );
  assert.equal((await post("/api/view_cart", {}, token)).total, 0);
  assert.match(await say("yes"), /Place this order/);
  assert.match(await say("yes"), /Extra confirmation/);
  assert.match(await say("yes"), /Order placed/);
});
test("explicit meal limits survive a quantity edit", async () => {
  const { token } = await connect(),
    say = (message) => post("/api/chat", { message }, token);
  assert.match(
    await say("order something spicy under 300"),
    /Place this order/,
  );
  assert.match(await say("make it 10"), /limit/);
  assert.equal((await post("/api/view_cart", {}, token)).items[0].quantity, 1);
});
test("a milder swap replaces the dish and keeps quantity", async () => {
  const { token } = await connect(),
    say = (message) => post("/api/chat", { message }, token);
  await say("order paneer");
  await say("make it two");
  const before = await post("/api/view_cart", {}, token);
  await say("swap the paneer for something less spicy");
  const after = await post("/api/view_cart", {}, token);
  assert.equal(after.items.length, 1);
  assert.equal(after.items[0].quantity, 2);
  assert(after.items[0].spice_level < before.items[0].spice_level);
});
test("invite grants add-only access, invalidates the host preview and supports revocation", async () => {
  const a = await connect({ ...profile, budget: 800 }),
    b = await connect();
  await a.call("add_to_cart", { dish_id: "D0001" });
  const { confirmation_id } = (await a.call("preview_order")).structuredContent;
  const { code } = await post("/api/share", {}, a.token);
  const add = () =>
    post("/api/contribute", { code, dish_id: "D0005", quantity: 1 }, b.token);
  const result = await add();
  assert(result.added, JSON.stringify(result));
  assert((await a.call("place_order", { confirmation_id })).isError);
  await fetch(url + "/api/share", {
    method: "DELETE",
    headers: { Authorization: "Bearer " + a.token },
  });
  assert((await add()).error);
});
test("a numeric selection uses the last suggestions and waits for confirmation", async () => {
  const { token } = await connect();
  const say = (message) => post("/api/chat", { message }, token);
  const choices = await say("suggest something spicy under 300");
  assert.match(choices, /My picks/);
  assert.match(await say("first one"), /Reply yes/);
  const cart = await post("/api/view_cart", {}, token);
  assert(choices.includes(cart.items[0].name));
  assert(cart.total <= 300);
  assert(
    (
      await post(
        "/api/add_to_cart",
        { dish_id: cart.items[0].id, quantity: 10 },
        token,
      )
    ).error,
  );
});
test("a contribution cannot exceed the host budget", async () => {
  const a = await connect(),
    b = await connect();
  const { code } = await post("/api/share", {}, a.token);
  const result = await post(
    "/api/contribute",
    { code, dish_id: "D0001", quantity: 2 },
    b.token,
  );
  assert.match(result.error, /budget/);
  assert.equal((await a.call("view_cart")).structuredContent.total, 0);
});
test("declining in chat revokes an external preview", async () => {
  const { call, token } = await connect();
  await call("add_to_cart", { dish_id: "D0001" });
  const { confirmation_id } = (await call("preview_order")).structuredContent;
  await post("/api/chat", { message: "no thanks" }, token);
  assert((await call("place_order", { confirmation_id })).isError);
});
test("an ambiguous edit asks once and never guesses a cart line", async () => {
  const { call, token } = await connect();
  for (const dish_id of ["D0003", "D0004"])
    await call("add_to_cart", { dish_id });
  const before = (await call("view_cart")).structuredContent;
  const answer = await post("/api/chat", { message: "remove the upma" }, token);
  assert.equal(answer.split("?").length, 2);
  assert.deepEqual((await call("view_cart")).structuredContent, before);
});
test("a dish request cannot match only a restaurant name", async () => {
  const { token } = await connect({
    ...profile,
    allergens: ["peanut"],
    budget: 400,
  });
  await post("/api/chat", { message: "Order a dosa under ₹400" }, token);
  const cart = await post("/api/view_cart", {}, token);
  assert.equal(cart.items.length, 1);
  assert.match(cart.items[0].name, /dosa/i);
  assert(cart.total <= 400);
});
test("a menu question gives details before opt-in and checkout", async () => {
  const { token } = await connect();
  const say = (message) => post("/api/chat", { message }, token);
  const cart = () => post("/api/view_cart", {}, token);
  assert.match(
    await say("Tell me about dish D0001"),
    /Mysore Masala Dosa.*Spice.*Allergens.*Add one/,
  );
  assert.equal((await cart()).items.length, 0);
  assert.match(await say("yes"), /Reply yes/);
  assert.equal((await cart()).items[0].id, "D0001");
  assert.match(await say("check my cart"), /Listed allergens/);
  assert.doesNotMatch(await say("yes"), /Order placed/);
  assert.match(await say("Tell me about dish D0002"), /isn’t available/);
});

test("voice approval needs a matching session, a preview and the complete phrase", async () => {
  const { token } = await connect();
  const say = (message, voice_session = "test-voice-session-1") =>
    post("/api/chat", { message, voice_session }, token);
  assert.match(await say("yes place order"), /fresh preview/);
  assert.match(
    await say("Hey Genie, order dosa under ₹400"),
    /yes place order/i,
  );
  assert.match(await say("yes"), /Nothing placed/);
  assert.match(
    await say("yes place order", "test-voice-session-2"),
    /fresh preview/,
  );
  assert.match(await say("Yes, place order."), /Order placed/);
  assert.match(await say("yes place order"), /fresh preview/);
});
test("voice checkout distinguishes review, final consent and refusal", async () => {
  const { token } = await connect({ ...profile, budget: 100 });
  const say = (message) =>
    post(
      "/api/chat",
      { message, voice_session: "test-voice-session-3" },
      token,
    );
  assert.match(await say("order a dosa"), /yes review total/i);
  assert.match(await say("yes place order"), /Nothing placed/);
  assert.match(await say("yes review total"), /yes confirm total/i);
  assert.match(await say("yes review total"), /Nothing placed/);
  assert.match(await say("no"), /No new order/);
  assert.match(await say("yes confirm total"), /fresh preview/);
  assert.match(await say("review my order"), /yes review total/i);
  assert.match(await say("yes review total"), /yes confirm total/i);
  assert.match(await say("yes confirm total"), /Order placed/);
});

test("food requests and speech variants browse without changing the cart", async () => {
  const { token } = await connect();
  for (const message of [
    "Order Food",
    "Order food now!",
    "I want to order some food",
    "Hey Genie, could I have some food now please?",
    "ordr fod",
    "I'm hungry",
  ]) {
    const reply = await post("/api/chat", { message }, token);
    assert.match(reply, /Open in Bengaluru.*Which would you like/);
  }
  assert.equal((await post("/api/view_cart", {}, token)).total, 0);
});

test("voice compares current suggestions, then adds only the chosen item", async () => {
  const { token } = await connect();
  const say = (message) =>
    post(
      "/api/chat",
      { message, voice_session: "test-voice-session-4" },
      token,
    );
  assert.match(await say("Order food now"), /Open in/);
  const page = await say("show more");
  assert.match(page, /More options/);
  const prices = Array.from(page.matchAll(/₹(\d+)/g), (m) => Number(m[1]));
  const reply = await say("Which one is cheapest?");
  assert.ok(reply.includes("₹" + Math.min(...prices)));
  assert.match(await say("Tell me about the second one"), /Option 2/);
  assert.equal((await post("/api/view_cart", {}, token)).total, 0);
  assert.match(await say("add it"), /yes place order/i);
  assert.equal((await post("/api/view_cart", {}, token)).total, prices[1]);
  assert.match(await say("yes"), /Nothing placed/);
});

test("spoken price limits persist across selection", async () => {
  const { token } = await connect();
  const say = (message) => post("/api/chat", { message }, token);
  await say("Order food");
  const options = await say("under three hundred rupees");
  assert.match(options, /Updated picks/);
  assert.ok([...options.matchAll(/₹(\d+)/g)].every((m) => Number(m[1]) <= 300));
  assert.match(await say("add it"), /Which option/);
  assert.match(await say("I'll take the first one"), /Place this order/);
});

test("a new dish request keeps the previous limit while browsing", async () => {
  const { token } = await connect();
  const ask = (message) => post("/api/chat", { message }, token);
  assert.match(await ask("Show the cheapest food under ₹150"), /My picks/);
  await ask("order a dosa");
  assert.ok((await post("/api/view_cart", {}, token)).total <= 150);
});
