// The few things Agentville asks of the desktop it runs on: show a
// notification, open a link in the browser, find Chrome for screenshots. Each
// is chosen here per platform as a plain command, so the choice can be tested
// on any machine; the callers run it.

import type { Notice } from "./notify.ts";

export interface Command {
  file: string;
  args: string[];
}

/** Control characters are dropped from anything shown, so a notification stays on one line. */
const oneLine = (text: string): string => text.replace(/[\u0000-\u001f]/g, " ");

/** AppleScript string literal: only quotes and backslashes need escaping. */
function appleScriptString(text: string): string {
  return `"${oneLine(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Notification servers on Linux may read the body as simple markup, so <, > and & are written as entities. */
function markupText(text: string): string {
  return oneLine(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The command that raises a notification, or null where there is no known way. */
export function notificationCommand(notice: Notice, platform: NodeJS.Platform = process.platform): Command | null {
  const title = notice.title.slice(0, 100);
  const body = notice.body.slice(0, 200);
  if (platform === "darwin") {
    return { file: "/usr/bin/osascript", args: ["-e", `display notification ${appleScriptString(body)} with title ${appleScriptString(title)} sound name "Glass"`] };
  }
  if (platform === "linux") {
    // notify-send (libnotify) talks to whichever notification daemon the desktop runs.
    // The sound hint is a freedesktop sound name; servers without sound ignore it.
    // "--" so a title that starts with a dash is not read as an option.
    return {
      file: "notify-send",
      args: ["--app-name=Agentville", "--hint=string:sound-name:message-new-instant", "--", oneLine(title), markupText(body)],
    };
  }
  return null;
}

/** The command that opens a link in the default browser, or null where there is no known way. */
export function openCommand(url: string, platform: NodeJS.Platform = process.platform): Command | null {
  if (platform === "darwin") return { file: "open", args: [url] };
  if (platform === "linux") return { file: "xdg-open", args: [url] };
  return null;
}

/**
 * Why a command could not be run, in words that never repeat its arguments.
 * Node's own error message includes the whole command line, and for pairing
 * that line carries the key.
 */
export function failureReason(file: string, error: unknown): string {
  const { code, status, signal } = (error ?? {}) as { code?: unknown; status?: unknown; signal?: unknown };
  if (code === "ENOENT") return `${file} is not installed`;
  if (typeof status === "number") return `${file} exited with status ${status}`;
  if (typeof signal === "string") return `${file} was stopped by ${signal}`;
  return `${file} could not be run`;
}

/**
 * Where to look for Chrome (or Chromium) for headless screenshots, in order.
 * AGENTVILLE_CHROME, if set, is tried first. Bare names are looked up on the PATH.
 */
export function chromeCandidates(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  const chosen = env.AGENTVILLE_CHROME ? [env.AGENTVILLE_CHROME] : [];
  if (platform === "darwin") return [...chosen, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  if (platform === "linux") return [...chosen, "google-chrome-stable", "google-chrome", "chromium", "chromium-browser"];
  return chosen;
}
