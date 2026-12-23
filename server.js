import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { session, logout, load, save, Problem, check } from "./store.js";
import { run, specs, profileSchema, status } from "./commerce.js";
import { remote } from "./mcp.js";
import { chat } from "./genie.js";
import { fileURLToPath } from "node:url";
export const app = express();
app.set("trust proxy", process.env.VERCEL ? 1 : false);
app.use(
  helmet({
    strictTransportSecurity: !!process.env.VERCEL,
    contentSecurityPolicy: {
      directives: { upgradeInsecureRequests: process.env.VERCEL ? [] : null },
    },
  }),
  express.json({ limit: "32kb" }),
  express.static("public"),
);
app.get("/health", (_, res) => res.json({ ok: true }));
const credentials = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(10).max(150),
});
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.post(
  ["/api/eval/token", "/api/signup", "/api/login"],
  rateLimit({ windowMs: 60000, limit: 100 }),
  async (req, res) => {
    const evalMode = req.path.endsWith("token"),
      login = req.path.endsWith("login");
    const { email, password } = evalMode ? {} : credentials.parse(req.body);
    const profile = login ? null : profileSchema.parse(req.body);
    if (!evalMode && !login) check(profile.address, "Enter your address.");
    res.json(await session(profile, email, password));
  },
);
app.use(async (req, res, next) => {
  req.token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
  req.row = req.token && (await load(req.token));
  if (!req.row)
    return res
      .status(401)
      .set("WWW-Authenticate", "Bearer")
      .json({ error: "Please sign in again." });
  next();
});
app.post("/mcp", remote);
app.all("/mcp", (_, res) => res.sendStatus(405));
app.post("/api/logout", async (req, res) => {
  await logout(req.token);
  res.json({ ok: true });
});
app.post("/api/reset", async (req, res) => {
  Object.assign(req.row.state, { pending: null, preview: null });
  await save(req.row);
  res.json({ ok: true });
});
app.get("/api/me", (req, res) => {
  const s = req.row.state;
  res.json({
    profile: s.profile,
    cart: run(s, "view_cart", {}),
    orders: s.orders.slice(0, 10).map((o) => ({ ...o, status: status(o) })),
  });
});
app.put("/api/profile", async (req, res) => {
  const profile = profileSchema.parse(req.body);
  Object.assign(req.row.state, {
    items: [],
    profile,
    preview: null,
    pending: null,
  });
  await save(req.row);
  res.json(profile);
});
for (const name of Object.keys(specs))
  app.post("/api/" + name, async (req, res) => {
    const s = req.row.state,
      result = run(s, name, req.body || {});
    if (
      ["add_to_cart", "preview_order", "place_order", "cancel_order"].includes(
        name,
      )
    ) {
      s.pending = null;
      await save(req.row);
    }
    res.json(result);
  });
app.post("/api/chat", async (req, res) => {
  const message = z.string().trim().min(1).max(600).parse(req.body.message);
  res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
  const emit = (x) => res.write("data: " + JSON.stringify(x) + "\n\n");
  try {
    const answer = await chat(req.row, message, emit);
    for (const delta of answer.match(/\S+\s*/g) || []) {
      emit({ delta });
      if (!process.env.TEST_DB) await new Promise((r) => setTimeout(r, 18));
    }
  } catch (e) {
    if (!(e instanceof Problem)) console.error(e);
    emit({
      error:
        e instanceof Problem
          ? e.message
          : "Could not complete that request. Review your cart.",
    });
  }
  res.end();
});
app.get("/api/events", async (req, res) => {
  const o = req.row.state.orders[0];
  res.set("Content-Type", "text/event-stream");
  if (!o) return res.end();
  let last = "",
    cycles = 0;
  const timer = setInterval(async () => {
    try {
      const current = (await load(req.token))?.state.orders[0];
      if (!current || current.order_id !== o.order_id) return res.end();
      const next = status(current);
      if (last !== next) {
        res.write(
          "data: " +
            JSON.stringify({ status: next, order_id: o.order_id }) +
            "\n\n",
        );
        last = next;
      }
      if (++cycles >= 10 || ["DELIVERED", "CANCELLED"].includes(next))
        res.end();
    } catch {
      res.end();
    }
  }, 2000);
  res.on("close", () => clearInterval(timer));
});
app.use((e, req, res, next) => {
  if (e instanceof z.ZodError)
    return res
      .status(400)
      .json({
        error:
          "Check " + e.issues[0].path.join(".") + " · " + e.issues[0].message,
      });
  if (e instanceof Problem || e.status === 400)
    return res.status(400).json({ error: e.message });
  console.error(e.message);
  res.status(500).json({ error: "Service unavailable." });
});
if (process.argv[1] === fileURLToPath(import.meta.url) && !process.env.VERCEL)
  app.listen(process.env.PORT || 3000);
export default app;
