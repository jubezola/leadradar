// Compila o CSS, depois arranca o compilador em modo watch e o servidor de desenvolvimento do Next.
import { spawn, spawnSync } from "node:child_process";

const node = process.execPath;
const first = spawnSync(node, ["scripts/build-css.mjs"], { stdio: "inherit" });
if (first.status !== 0) process.exit(first.status ?? 1);

const css = spawn(node, ["scripts/build-css.mjs", "--watch"], { stdio: "inherit" });
const next = spawn(node, ["node_modules/next/dist/bin/next", "dev", "--webpack", ...process.argv.slice(2)], { stdio: "inherit" });

const stop = () => {
  css.kill();
  next.kill();
  process.exit();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
next.on("exit", stop);
