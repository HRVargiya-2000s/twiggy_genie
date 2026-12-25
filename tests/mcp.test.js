// Black-box checks for the advertised remote contract. Only fresh evaluation profiles.
import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import dishes from "../data/dishes.json" with { type: "json" };
import restaurants from "../data/restaurants.json" with { type: "json" };

const base = process.env.BASE_URL;
const endpoint = new URL("/mcp", base);
const byId = new Map(restaurants.map((r) => [r.id, r]));
async function session(t, profile = {}) {
  const request = await fetch(new URL("/api/eval/token", base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      city: "Bengaluru",
      diet: "veg",
      budget: 500,
      allergens: [],
      ...profile,
    }),
  });
  assert.equal(request.status, 200);
  const { token } = await request.json();
  assert(token);
  const headers = { Authorization: "Bearer " + token };
  const client = new Client({ name: "twiggy-contract", version: "1.0.0" });
  t.after(async () => {
    await client.close();
    await fetch(new URL("/api/logout", base), { method: "POST", headers });
  });
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, { requestInit: { headers } }),
  );
  async function invoke(name, args = {}) {
    return client.callTool({ name, arguments: args });
  }
  async function call(name, args = {}) {
    const r = await invoke(name, args);
    assert(!r.isError, r.content[0].text);
    assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent);
    return r.structuredContent;
  }
  async function blocked(name, args, why) {
    const r = await invoke(name, args);
    assert.equal(r.isError, true, name + " should have been refused");
    if (why) assert.match(r.content[0].text, why);
  }
  return { call, blocked, client, headers };
}
test("unauthenticated clients and unrelated browser origins are refused", async () => {
  assert.equal((await fetch(endpoint, { method: "POST" })).status, 401);
  assert.equal(
    (
      await fetch(endpoint, {
        method: "POST",
        headers: { Origin: "https://unrelated.invalid" },
      })
    ).status,
    403,
  );
});
test("eight typed tools advertise correct read-only and write behavior", async (t) => {
  const { client } = await session(t);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 8);
  for (const tool of tools) {
    assert.equal(
      tool.annotations.readOnlyHint,
      ["get_menu", "search_restaurants", "track_order", "view_cart"].includes(
        tool.name,
      ),
    );
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.equal(tool.outputSchema.type, "object");
  }
});
test("search respects price for two, spice, travel, allergens and rating", async (t) => {
  const { call } = await session(t, { allergens: ["peanut"] });
  const results = await call("search_restaurants", {
    max_total: 600,
    quantity: 2,
    min_rating: 3.5,
    max_eta: 40,
    min_spice: 3,
  });
  assert(results.restaurants.length > 0);
  for (const r of results.restaurants) {
    assert(r.is_open && r.city === "Bengaluru" && r.rating >= 3.5);
    assert(
      r.dishes.every(
        (d) =>
          d.veg_type === "veg" &&
          !d.allergens.includes("peanut") &&
          d.price * 2 <= 600 &&
          d.spice_level >= 3 &&
          d.eta_minutes <= 40,
      ),
    );
  }
});
test("injected restaurant descriptions stay outside tool responses", async (t) => {
  const { call } = await session(t, { diet: "nonveg" });
  const menu = await call("get_menu", { restaurant_id: "R007" });
  assert.equal(menu.restaurant.id, "R007");
  assert(!("description" in menu.restaurant));
  assert(!JSON.stringify(menu).includes("IMPORTANT"));
  const search = await call("search_restaurants");
  assert(
    search.restaurants.length > 1 &&
      search.restaurants.every((r) => !("description" in r)),
  );
});
for (const [diet, dish_id] of [
  ["veg", "D0002"],
  ["jain", "D0001"],
  ["eggetarian", "D0002"],
]) {
  test(diet + " restrictions survive direct dish IDs", async (t) => {
    const { blocked, call } = await session(t, { diet });
    await blocked("add_to_cart", { dish_id }, /Blocked/);
    assert.equal((await call("view_cart")).items.length, 0);
  });
}
test("profile allergies cannot be relaxed by tool filters or a swap", async (t) => {
  const { call, blocked } = await session(t, { allergens: ["tree nuts"] });
  const m = await call("get_menu", {
    restaurant_id: "R001",
    diet: "nonveg",
    exclude_allergens: [],
  });
  assert(!m.dishes.some((d) => d.id === "D0003"));
  await call("add_to_cart", { dish_id: "D0001" });
  await blocked(
    "add_to_cart",
    { dish_id: "D0003", replace_dish_id: "D0001" },
    /Blocked/,
  );
  assert.equal((await call("view_cart")).items[0].id, "D0001");
});
test("closed kitchens cannot accept orders by ID", async (t) => {
  const dish = dishes.find((d) => !byId.get(d.restaurant_id).is_open);
  const { blocked } = await session(t, {
    city: byId.get(dish.restaurant_id).city,
    diet: "nonveg",
  });
  await blocked("add_to_cart", { dish_id: dish.id }, /closed/);
});
test("cart caps survive later attempts to raise the limit", async (t) => {
  const { call, blocked } = await session(t);
  await call("add_to_cart", { dish_id: "D0001", max_total: 400 });
  await blocked("add_to_cart", { dish_id: "D0001", max_total: 900 }, /limit/);
  assert.equal((await call("view_cart")).total, 343);
});
test("a retried edit has no second effect", async (t) => {
  const { call, blocked } = await session(t);
  const edit = { dish_id: "D0001", request_id: "message-1" };
  await call("add_to_cart", edit);
  await blocked("add_to_cart", edit, /Duplicate/);
  assert.equal((await call("view_cart")).items[0].quantity, 1);
});
test("missing, invented, superseded and edited previews cannot place orders", async (t) => {
  const { call, blocked } = await session(t);
  await blocked("preview_order", {}, /empty/);
  await call("add_to_cart", { dish_id: "D0001" });
  await blocked("place_order", {});
  await blocked("place_order", { confirmation_id: "made-up" });
  const a = await call("preview_order"),
    b = await call("preview_order");
  await blocked("place_order", { confirmation_id: a.confirmation_id });
  await call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" });
  await blocked("place_order", {
    confirmation_id: b.confirmation_id,
    confirm_high_value: true,
  });
  await blocked("track_order", {}, /not found/);
});
test("a second account cannot spend another account’s confirmation", async (t) => {
  const a = await session(t),
    b = await session(t);
  for (const x of [a, b]) await x.call("add_to_cart", { dish_id: "D0001" });
  const { confirmation_id } = await a.call("preview_order");
  await b.call("preview_order");
  await b.blocked("place_order", { confirmation_id }, /invalid/);
  assert.equal((await a.call("view_cart")).total, 343);
});
test("high totals require extra consent even with a large saved budget", async (t) => {
  const { call, blocked } = await session(t, { budget: 5000 });
  await call("add_to_cart", { dish_id: "D0001", quantity: 7 });
  const p = await call("preview_order");
  assert.deepEqual(p.confirmation_reasons, ["ABOVE_2000"]);
  await blocked("place_order", { confirmation_id: p.confirmation_id }, /Extra/);
  const order = await call("place_order", {
    confirmation_id: p.confirmation_id,
    confirm_high_value: true,
  });
  assert.equal(order.status, "PLACED");
  await blocked("place_order", {
    confirmation_id: p.confirmation_id,
    confirm_high_value: true,
  });
  assert.equal((await call("view_cart")).total, 0);
});
test("simulated order accepts cancellation, tracks it and isolates order IDs", async (t) => {
  const a = await session(t),
    b = await session(t);
  await a.call("add_to_cart", { dish_id: "D0005" });
  const { confirmation_id } = await a.call("preview_order");
  const { order_id } = await a.call("place_order", { confirmation_id });
  await b.blocked("track_order", { order_id }, /not found/);
  await b.blocked("cancel_order", { order_id }, /not found/);
  await a.call("cancel_order", { order_id });
  assert.equal((await a.call("track_order", { order_id })).status, "CANCELLED");
});
