// Starts the hub at login, so the village is there without a terminal left
// open. Linux only for now: a systemd user service.
//
//   npm run service -- install     write the unit, enable it and start the hub
//   npm run service -- uninstall   stop the hub, disable and remove the unit
//   npm run service -- status
//
// The unit runs this folder with the node that ran this command. If you move
// the folder or change node versions, run install again.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { SERVICE_NAME, servicePath, stableNode, unitFile, unitPath } from "../hub/loginService.ts";

const repoRoot = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const file = unitPath(process.env, homedir());

/** `systemctl --user ...`: whether it succeeded, and what it printed. */
function systemctl(args: string[], quiet = false): { ok: boolean; out: string } {
  try {
    return { ok: true, out: execFileSync("systemctl", ["--user", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", quiet ? "ignore" : "inherit"] }).trim() };
  } catch (error) {
    // is-active and is-enabled answer through their exit code, and still print the state.
    const out = (error as { stdout?: unknown }).stdout;
    return { ok: false, out: typeof out === "string" ? out.trim() : "" };
  }
}

const realpathOrNull = (file: string): string | null => {
  try {
    return realpathSync(file);
  } catch {
    return null;
  }
};

function install(): void {
  const { node, transient } = stableNode(process.execPath, process.env.PATH, realpathOrNull);
  if (transient) {
    console.warn(`Note: node is running from ${dirname(process.execPath)}, which a Nix garbage collection or upgrade can remove.`);
    console.warn("If the hub stops starting later, install node in your profile (or system packages) and run this again.");
  }
  const text = unitFile({ node, repoRoot, path: servicePath(process.env.PATH, dirname(node)), port: process.env.AGENTVILLE_PORT });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`Wrote ${file}`);
  if (!systemctl(["daemon-reload"]).ok) {
    console.error("systemctl --user did not answer. Is there a systemd user session (are you logged in, not in a container)?");
    process.exit(1);
  }
  // restart rather than start, so installing again picks up the new unit.
  if (!systemctl(["enable", SERVICE_NAME]).ok || !systemctl(["restart", SERVICE_NAME]).ok) {
    console.error(`The hub did not start. See: systemctl --user status ${SERVICE_NAME}`);
    process.exit(1);
  }
  console.log(`Enabled and started ${SERVICE_NAME}: the hub now starts when you log in.`);
  console.log("Logs: journalctl --user -u agentville -f");
}

function uninstall(): void {
  if (!existsSync(file)) return console.log(`Nothing to remove: ${file} does not exist`);
  systemctl(["disable", "--now", SERVICE_NAME], true);
  rmSync(file);
  systemctl(["daemon-reload"], true);
  console.log(`Stopped and removed ${SERVICE_NAME} (${file})`);
}

function status(): void {
  if (!existsSync(file)) return console.log(`not installed  (${file})`);
  const active = systemctl(["is-active", SERVICE_NAME], true).out || "unknown";
  const enabled = systemctl(["is-enabled", SERVICE_NAME], true).out || "unknown";
  const runs = /^ExecStart=(.*)$/m.exec(readFileSync(file, "utf8"))?.[1] ?? "?";
  console.log(`installed, ${enabled}, ${active}  (${file})`);
  console.log(`runs: ${runs}`);
}

const action = process.argv[2];
if (process.platform !== "linux") {
  console.error("Starting at login is only built for Linux so far (systemd). On macOS, leave `npm start` running in a terminal.");
  process.exit(1);
}
if (action === "install") install();
else if (action === "uninstall") uninstall();
else if (action === "status") status();
else {
  console.error("Usage: npm run service -- install|uninstall|status");
  process.exit(1);
}
