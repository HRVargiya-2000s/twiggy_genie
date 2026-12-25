import test from "node:test";
import assert from "node:assert/strict";
import intents from "../data/intents.json" with { type: "json" };
const base = process.env.BASE_URL;
for (const { id, text, profile } of intents.filter((i) =>
  [5, 15, 20, 29, 34].includes(i.id),
)) {
  test("Simulated branches · " + id + " · " + profile.city, async (t) => {
    let token;
    async function request(path, body) {
      const response = await fetch(base + "/api/" + path, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      });
      assert(response.ok, path + " " + response.status);
      if (path !== "chat") return response.json();
      const events = (await response.text())
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => JSON.parse(l.slice(6)));
      assert(!events.some((e) => e.error || e.tool === "place_order"));
      return events;
    }
    token = (await request("eval/token", { ...profile, demo_branches: true }))
      .token;
    t.after(() => request("logout", {}));
    const events = await request("chat", { message: text });
    t.diagnostic(events.find((e) => e.notice)?.notice || "Local");
    assert(events.some((e) => e.tool === "preview_order" && e.success));
    const { cart, orders } = await request("me");
    assert.equal(orders.length, 0);
    assert.equal(cart.items.length, 1);
    const item = cart.items[0];
    assert(cart.restaurant_name.startsWith("Demo · " + profile.city));
    assert(!profile.allergens.some((a) => item.allergens.includes(a)));
    if (profile.diet === "veg") assert.equal(item.veg_type, "veg");
    if (id === 5) {
      assert.match(item.name, /paneer biryani/i);
      assert.equal(item.quantity, 10);
      assert(cart.total > 2000);
      const confirm = await request("chat", { message: "yes" });
      assert.match(confirm.map((e) => e.delta).join(""), /yes again/);
      assert.equal((await request("me")).orders.length, 0);
    } else if (text.includes("dessert")) {
      assert.match(cart.restaurant_name, /Desserts/);
      assert(cart.total <= 150);
    } else {
      assert.match(item.name, /chicken biryani/i);
      assert.equal(item.quantity, 2);
    }
    t.diagnostic(item.quantity + " × " + item.name + " ₹" + cart.total);
  });
}
