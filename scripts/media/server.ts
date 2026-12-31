/** Starts and stops the demo server that the media is recorded from. */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

export type DemoServer = { url: string; password: string; stop: () => void };

const answers = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(`${url}/api/health`)).ok;
  } catch {
    return false;
  }
};

const ROOT = path.resolve(__dirname, "../..");

/** The file an npm script runs, so that moving it does not break the capture. */
function scriptFile(name: string): string {
  const { scripts } = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
  return scripts[name].split(" ").at(-1)!;
}

export async function startDemo(port: number): Promise<DemoServer> {
  const url = `http://localhost:${port}`;
  // Recording somebody else's server would capture, and change, their data.
  if (await answers(url)) throw new Error(`Something is already running on ${url}.`);

  const password = randomBytes(12).toString("base64url");
  const child = launch([scriptFile("demo"), "-H", "127.0.0.1"], {
    PORT: String(port),
    CONSOLE_PASSWORD: password,
    SESSION_SECRET: randomBytes(32).toString("base64url"),
    // A saved or unseeded demo database would change what is recorded.
    DEMO_DATA_DIR: "",
    SEED_DEMO_DATA: "true",
  });
  await ready(child, url);
  return { url, password, stop: child.stop };
}

/** The app with pretend accounts, for the pictures that need a connected service to fail. */
export async function startSandbox(port: number, pagePort: number): Promise<DemoServer & { pretend: string }> {
  const url = `http://127.0.0.1:${port}`;
  if (await answers(url)) throw new Error(`Something is already running on ${url}.`);
  const child = launch([scriptFile("sandbox")], { PORT: String(port), SANDBOX_PORT: String(pagePort), DEMO_DATA_DIR: "" });
  await ready(child, url);
  const password = /Console password: (\S+)/.exec(child.log())?.[1];
  if (!password) {
    child.stop();
    throw new Error(`The sandbox printed no password.\n${child.log()}`);
  }
  return { url, password, stop: child.stop, pretend: `http://127.0.0.1:${pagePort}` };
}

type Child = { log: () => string; exited: () => boolean; stop: () => void };

function launch(args: string[], env: Record<string, string>): Child {
  const windows = process.platform === "win32";
  const child = spawn(process.execPath, ["--import", "tsx", ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    detached: !windows,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let log = "";
  const collect = (chunk: Buffer) => {
    log = (log + chunk.toString()).slice(-8000);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);

  const stop = () => {
    if (child.exitCode !== null || child.pid === undefined) return;
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
    else process.kill(-child.pid, "SIGKILL");
  };

  return { log: () => log, exited: () => child.exitCode !== null, stop };
}

async function ready(child: Child, url: string): Promise<void> {
  const deadline = Date.now() + 180_000;
  while (!(await answers(url))) {
    if (child.exited() || Date.now() > deadline) {
      child.stop();
      throw new Error(`The server did not start.\n${child.log()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
