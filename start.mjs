import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
const bin =
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python";
export const python = existsSync(bin) ? bin : "python";
export function backend(port, env = process.env) {
  return spawn(
    python,
    [
      "-m",
      "uvicorn",
      "backend.main:app",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
      "--log-level",
      "warning",
    ],
    { stdio: "inherit", env },
  );
}
if (process.argv[1] === import.meta.filename) {
  const api = backend(8310);
  let ready = false;
  for (let i = 0; i < 200; i++) {
    if (api.exitCode !== null) break;
    if (
      await fetch("http://127.0.0.1:8310/health")
        .then((r) => r.ok)
        .catch(() => false)
    ) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) {
    api.kill();
    throw Error(
      "FastAPI failed to start. Check your virtual environment and port 8310.",
    );
  }
  const web = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      process.argv[2] === "dev" ? "dev" : "start",
      "-p",
      process.env.PORT || "3000",
    ],
    { stdio: "inherit" },
  );
  function stop() {
    api.kill();
    web.kill();
  }
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
  for (const child of [web, api])
    child.once("exit", (code) => {
      if (code) process.exitCode = code;
      stop();
    });
}
