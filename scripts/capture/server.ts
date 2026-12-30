/** Starts and stops the demo server that the media is recorded from. */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";

export type DemoServer = { url: string; password: string; stop: () => void };

const answers = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(`${url}/api/health`)).ok;
  } catch {
    return false;
  }
};

export async function startDemo(port: number): Promise<DemoServer> {
  const url = `http://localhost:${port}`;
  // Recording somebody else's server would capture, and change, their data.
  if (await answers(url)) throw new Error(`Something is already running on ${url}.`);

  const password = randomBytes(12).toString("base64url");
  const windows = process.platform === "win32";
  const child = spawn(process.execPath, ["--import", "tsx", "scripts/demo.ts", "-H", "127.0.0.1"], {
    cwd: path.resolve(__dirname, "../.."),
    env: {
      ...process.env,
      PORT: String(port),
      CONSOLE_PASSWORD: password,
      SESSION_SECRET: randomBytes(32).toString("base64url"),
      // A saved or unseeded demo database would change what is recorded.
      DEMO_DATA_DIR: "",
      SEED_DEMO_DATA: "true",
    },
    detached: !windows,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let log = "";
  const collect = (chunk: Buffer) => {
    log = (log + chunk.toString()).slice(-4000);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);

  const stop = () => {
    if (child.exitCode !== null || child.pid === undefined) return;
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
    else process.kill(-child.pid, "SIGKILL");
  };

  const deadline = Date.now() + 180_000;
  while (!(await answers(url))) {
    if (child.exitCode !== null || Date.now() > deadline) {
      stop();
      throw new Error(`The demo did not start.\n${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { url, password, stop };
}
