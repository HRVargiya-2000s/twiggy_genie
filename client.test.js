import test from "node:test";
import assert from "node:assert/strict";
import { openSession, api } from "./app/client.js";

test("a failed guest sign-in can reconnect, and an interrupted chat is never replayed", async (t) => {
  const originalStorage = globalThis.sessionStorage;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {},
  });
  t.after(() =>
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: originalStorage,
    }),
  );
  const paths = [];
  const mock = t.mock.method(globalThis, "fetch", async (path) => {
    paths.push(path);
    if (paths.length === 1 || path === "/api/chat")
      return new Response("Service unavailable", { status: 503 });
    if (path === "/api/eval/token")
      return Response.json({ token: "test-session" });
    return Response.json({ cart: { items: [] } });
  });
  const first = openSession();
  assert.equal(first, openSession());
  await assert.rejects(first, /eval\/token, HTTP 503/);
  const session = await openSession();
  assert.deepEqual(session.cart.items, []);
  await assert.rejects(api("chat", { message: "yes" }), /HTTP 503/);
  assert.deepEqual(paths, [
    "/api/eval/token",
    "/api/eval/token",
    "/api/me",
    "/api/chat",
  ]);
  mock.mock.restore();
});
