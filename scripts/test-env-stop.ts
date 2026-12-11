/** Stops the local test environment started by `npm run test-env` (only the PIDs it recorded). Data is kept. */
import { existsSync, readFileSync, rmSync } from "node:fs";

const PID_FILE = ".data/test-env.pid.json";
if (!existsSync(PID_FILE)) {
  console.log("test environment is not running (no .data/test-env.pid.json)");
  process.exit(0);
}
const { launcher, server, port } = JSON.parse(readFileSync(PID_FILE, "utf8")) as { launcher: number; server: number; port: string };
for (const pid of [server, launcher]) {
  try {
    process.kill(pid);
    console.log(`stopped pid ${pid}`);
  } catch {
    console.log(`pid ${pid} was not running`);
  }
}
rmSync(PID_FILE, { force: true });
console.log(`port ${port} released; data in .data/test-env is kept`);
