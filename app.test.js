import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { run, status, restaurants, dishById, specs } from "./commerce.js";
import { app } from "./server.js";
import { once } from "node:events";
process.env.TEST_DB = "1";
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.GEMINI_API_KEY;
const profile = { city: "Bengaluru", diet: "veg", allergens: [], budget: 500 };
const state = () => ({ profile, items: [], orders: [] });
let server, url;
const clients = [];
before(async () => {
  server = app.listen(0);
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  for (const c of clients) await c.close();
  server.close();
});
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
async function connect() {
  const { token } = await post("/api/eval/token", profile);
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
  assert.deepEqual(tools.map((x) => x.name).sort(), Object.keys(specs).sort());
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
test("expired, invalidated and missing previews", () => {
  const s = state();
  run(s, "add_to_cart", { dish_id: "D0001" });
  const { confirmation_id } = run(s, "preview_order", {}, 0);
  assert.throws(() => run(s, "place_order", { confirmation_id }, 300000));
  run(s, "add_to_cart", { dish_id: "D0001" });
  assert.throws(() => run(s, "place_order", { confirmation_id }, 1));
  assert.throws(() => run(s, "place_order", {}));
});
test("diet, allergen and closure enforced on direct cart calls", () => {
  const ds = [...dishById.values()];
  for (const [p, d] of [
    [profile, ds[1]],
    [{ ...profile, diet: "jain" }, ds[0]],
    [{ ...profile, diet: "eggetarian" }, ds[1]],
    [
      { ...profile, allergens: ["peanuts"] },
      ds.find(
        (d) =>
          d.allergens.includes("peanut") &&
          d.veg_type === "veg" &&
          restaurants.some(
            (r) =>
              r.id === d.restaurant_id && r.city === profile.city && r.is_open,
          ),
      ),
    ],
    [
      profile,
      ds.find((d) =>
        restaurants.some(
          (r) =>
            r.id === d.restaurant_id && r.city === profile.city && !r.is_open,
        ),
      ),
    ],
  ]) {
    assert(d);
    assert.throws(
      () => run({ ...state(), profile: p }, "add_to_cart", { dish_id: d.id }),
      /Blocked|closed/,
    );
  }
});
test("large orders require extra consent and simulate all five stages", () => {
  const s = state();
  s.profile = { ...profile, budget: 9000 };
  run(s, "add_to_cart", { dish_id: "D0001", quantity: 7 });
  const { confirmation_id } = run(s, "preview_order", {}, 0);
  assert.throws(() => run(s, "place_order", { confirmation_id }, 1), /Extra/);
  const o = run(
    s,
    "place_order",
    { confirmation_id, confirm_high_value: true },
    1,
  );
  assert.deepEqual(
    [1, 30001, 60001, 90001, 120001].map((t) => status(o, t)),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"],
  );
  assert.throws(() => run(s, "cancel_order", { order_id: o.order_id }, 60001));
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
    email: "sample@example.org",
    password: "test-login-123",
    address: "Centre",
  };
  const { token } = await post("/api/signup", body);
  assert(token);
  await post("/api/logout", {}, token);
  assert((await post("/api/view_cart", {}, token)).error);
  assert((await post("/api/login", body)).token);
  assert(
    (await post("/api/login", { ...body, password: "incorrect-password" }))
      .error,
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
test("coordinates determine travel time and filters respect ETA", () => {
  const s = state();
  const { lat, lng } = restaurants[0];
  s.profile = { ...profile, lat, lng };
  const menu = run(s, "get_menu", { restaurant_id: "R001", max_eta: 10 });
  assert(menu.dishes.some((d) => d.id === "D0001" && d.eta_minutes === 10));
  assert(menu.dishes.every((d) => d.eta_minutes <= 10));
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
