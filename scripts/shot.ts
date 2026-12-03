// Takes a screenshot of a page in headless Chrome after letting it run for a
// while in real time, so animation is visible. Used to check the village
// without a person looking at it.
//
//   npm run shot -- <output.png> [path=/] [waitMs=5000] [js to evaluate first]
//
// The optional JavaScript runs in the page before the capture, and its result
// is printed; use it to press keys or read state. If it returns a PNG data
// URL, that image is saved instead of a screenshot.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import WebSocket from "ws";
import { chromeCandidates } from "../hub/desktop.ts";
import { HUB_PORT } from "../shared/events.ts";

/** The first candidate that exists: a full path as given, a bare name on the PATH. */
function findChrome(): string | null {
  for (const candidate of chromeCandidates()) {
    if (isAbsolute(candidate)) {
      if (existsSync(candidate)) return candidate;
      continue;
    }
    for (const dir of (process.env.PATH ?? "").split(delimiter)) {
      if (dir && existsSync(join(dir, candidate))) return join(dir, candidate);
    }
  }
  return null;
}

const CHROME = findChrome();
if (!CHROME) {
  console.error("Could not find Google Chrome or Chromium. Install one, or set AGENTVILLE_CHROME to its path.");
  process.exit(1);
}
const DEBUG_PORT = 9333;
const DATA_URL = "data:image/png;base64,";
let savedFromScript = false;

const [output, path = "/", wait = "5000", script] = process.argv.slice(2);
if (!output) {
  console.error("Usage: npm run shot -- <output.png> [path] [waitMs] [js]");
  process.exit(1);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const profile = mkdtempSync(join(tmpdir(), "agentville-shot-"));
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    "--window-size=1440,900",
    "--hide-scrollbars",
    "--no-first-run",
    "--autoplay-policy=no-user-gesture-required", // so sound can be checked without a click
    "about:blank",
  ],
  { stdio: "ignore" },
);

async function pageSocketUrl(): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      const targets = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()) as Array<{
        type: string;
        webSocketDebuggerUrl: string;
      }>;
      const page = targets.find((target) => target.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // Chrome is still starting.
    }
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}

try {
  const ws = new WebSocket(await pageSocketUrl());
  await new Promise((resolve, reject) => ws.once("open", resolve).once("error", reject));

  let nextId = 1;
  const pending = new Map<number, (result: Record<string, unknown>) => void>();
  const errors: string[] = [];
  ws.on("message", (data) => {
    const message = JSON.parse(String(data)) as {
      id?: number;
      method?: string;
      result?: Record<string, unknown>;
      params?: { exceptionDetails?: { text?: string; exception?: { description?: string } } };
    };
    if (message.id !== undefined) pending.get(message.id)?.(message.result ?? {});
    if (message.method === "Runtime.exceptionThrown") {
      const details = message.params?.exceptionDetails;
      errors.push(details?.exception?.description ?? details?.text ?? "unknown error");
    }
  });
  const send = (method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.navigate", { url: `http://localhost:${HUB_PORT}${path}` });
  await sleep(Number(wait));

  if (script) {
    const result = (await send("Runtime.evaluate", { expression: script, returnByValue: true, awaitPromise: true })) as {
      result?: { value?: unknown };
    };
    const value = result.result?.value;
    // A script that returns an image saves that image instead of a screenshot.
    if (typeof value === "string" && value.startsWith(DATA_URL)) {
      writeFileSync(output, Buffer.from(value.slice(DATA_URL.length), "base64"));
      console.log(`saved ${output} (from script)`);
      ws.close();
      savedFromScript = true;
    } else {
      console.log("script result:", JSON.stringify(value));
      await sleep(600);
    }
  }

  if (!savedFromScript) {
    const shot = (await send("Page.captureScreenshot", { format: "png" })) as { data: string };
    writeFileSync(output, Buffer.from(shot.data, "base64"));
    console.log(`saved ${output}`);
    ws.close();
  }
  if (errors.length > 0) console.log(`page errors:\n${errors.join("\n")}`);
} finally {
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
