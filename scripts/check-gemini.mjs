// Explicitly run against a deployment. A local fallback must never count as a model success.
import assert from "node:assert/strict";
const base = process.env.BASE_URL || "https://twiggygenie-khaki.vercel.app";
let token;
async function api(path, body) {
  const res = await fetch(new URL("/api/" + path, base), {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  assert(res.ok, path + " failed with HTTP " + res.status);
  return path === "chat" ? res.text() : res.json();
}
token = (
  await api("eval/token", {
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 400,
  })
).token;
assert(token);
try {
  const raw = await api("chat", { message: "Order a dosa under ₹400" });
  const events = raw
    .split("\n")
    .filter((x) => x.startsWith("data: "))
    .map((x) => JSON.parse(x.slice(6)));
  const model = events.find((x) => x.model?.includes("gemini"));
  assert(
    model,
    events.find((x) => x.notice)?.notice || "No validated Gemini result",
  );
  assert(
    (model.usage?.totalTokenCount ?? model.usage?.total_tokens) > 0,
    "Missing model usage",
  );
  assert(events.some((x) => x.tool === "preview_order" && x.success));
  const { cart, orders } = await api("me");
  assert.equal(orders.length, 0);
  assert(
    cart.total > 0 &&
      cart.total <= 400 &&
      cart.items.every(
        (d) =>
          /dosa/i.test(d.name) &&
          d.veg_type === "veg" &&
          !d.allergens.includes("peanut"),
      ),
  );
  console.log(
    model.model,
    "verified with usage and safe preview. No order placed.",
  );
} finally {
  await api("logout", {});
}
