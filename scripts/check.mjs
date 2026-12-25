import { backend, python } from "./start.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
const testing = process.argv[2] === "test";
const mcp = process.argv[2] === "mcp";
const folder = mkdtempSync(join(tmpdir(), "twiggy-"));
const port = Number(process.env.TEST_PORT || 8397);
const remote = !testing && process.env.BASE_URL;
const env = {
  ...process.env,
  BASE_URL: remote || "http://127.0.0.1:" + port,
  TWIGGY_DB: join(folder, "temp.sqlite"),
};
for (const k of ["VERCEL", "DATABASE_URL", "POSTGRES_URL", "TWIGGY_TEST"])
  delete env[k];
if (!remote) env.TWIGGY_TEST = "1";
if (testing) delete env.GEMINI_API_KEY;
async function execute(program, args) {
  const [code] = await once(
    spawn(program, args, { stdio: "inherit", env }),
    "exit",
  );
  if (code !== 0) throw Error("Check failed");
}
let api;
try {
  if (testing)
    await execute(python, ["-m", "unittest", "backend.test_commerce"]);
  if (!remote) {
    api = backend(port, env);
    for (let i = 0; i < 150; i++) {
      if (api.exitCode !== null || i === 149)
        throw Error("Unable to start test API");
      if (
        await fetch(env.BASE_URL + "/health")
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  await execute(
    process.execPath,
    testing
      ? [
          "--test",
          "--test-concurrency=1",
          "tests/app.test.js",
          "tests/client.test.js",
          "tests/mcp.test.js",
          "tests/demo.test.js",
        ]
      : mcp
        ? ["--test", "tests/mcp.test.js"]
        : ["evaluations/eval.js"],
  );
} finally {
  if (api?.exitCode === null) {
    api.kill();
    await once(api, "exit");
  }
  rmSync(folder, { recursive: true, force: true });
}
