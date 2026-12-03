// "Waiting on you", sent to a phone. Off unless switched on.
//
// The desktop notification (notify.ts) is only seen at the desk. This sends
// the same moment to a web address: an ntfy topic, or any webhook that takes
// JSON. It is set in agentville.local.json, beside the environments:
//
//   "push": { "preset": "ntfy", "url": "https://ntfy.sh/your-topic" }
//
// - "preset": "ntfy" or "webhook" (default "webhook").
// - "url": https, or http only to this machine. No user name or password in it.
// - "everyMinutes": at most one message per villager in this many minutes (default 10).
// - "detail": true adds what it is waiting for (a command, a file name). Off by
//   default: a push service, and the phone's lock screen, see the message.
//
// An optional token, sent as "Authorization: Bearer ...", is kept in
// data/push-token, readable by you alone (npm run push -- token). It is never
// printed or logged, and the address is logged by its host only.
//
// What is sent, unless "detail" is on: the villager's name, "needs you", and a
// short line ("Permission for Bash", or "Waiting for your answer") with the
// environment's name. No prompts, tool input, paths or file contents.

import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Agent } from "../shared/events.ts";
import { labelOf } from "../shared/names.ts";
import { CONFIG_FILE } from "./environments.ts";

export const TOKEN_FILE = fileURLToPath(new URL("../data/push-token", import.meta.url));
const DEFAULT_EVERY_MINUTES = 10;
/** However many villagers are waiting, no more than this many messages in an hour. */
export const HOURLY_CEILING = 30;
const SEND_TIMEOUT_MS = 5000;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export interface PushConfig {
  preset: "ntfy" | "webhook";
  url: URL;
  everyMs: number;
  detail: boolean;
}

export interface PushMessage {
  /** "Bram needs you" */
  title: string;
  /** "Permission for Bash · Work" */
  body: string;
  villager: string;
  environment: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Read the "push" block of agentville.local.json. Null when there is none (off). Throws saying what is wrong. */
export function parsePush(raw: unknown): PushConfig | null {
  if (raw === undefined || raw === null) return null;
  if (!isObject(raw)) throw new Error('"push" must be an object');
  for (const key of Object.keys(raw)) if (!["preset", "url", "everyMinutes", "detail", "enabled"].includes(key)) throw new Error(`push has no setting called "${key}"`);
  if (raw.enabled === false) return null;
  const preset = raw.preset ?? "webhook";
  if (preset !== "ntfy" && preset !== "webhook") throw new Error('push "preset" must be "ntfy" or "webhook"');
  if (typeof raw.url !== "string") throw new Error('push "url" is required');
  let url: URL;
  try {
    url = new URL(raw.url);
  } catch {
    throw new Error('push "url" is not a web address');
  }
  if (url.username || url.password) throw new Error('push "url" must not hold a user name or password; put a token in data/push-token');
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) throw new Error('push "url" must be https (http only to this machine)');
  if (preset === "ntfy" && url.pathname.split("/").filter(Boolean).length === 0) throw new Error('an ntfy "url" names the topic: https://ntfy.sh/your-topic');
  const every = raw.everyMinutes ?? DEFAULT_EVERY_MINUTES;
  if (typeof every !== "number" || !(every >= 1) || every > 24 * 60) throw new Error('push "everyMinutes" must be a number from 1 to 1440');
  if (raw.detail !== undefined && typeof raw.detail !== "boolean") throw new Error('push "detail" must be true or false');
  return { preset, url, everyMs: every * 60_000, detail: raw.detail === true };
}

/** The token, if there is one. A file others can read is refused, so nothing is sent with it. */
export function readToken(file = TOKEN_FILE): { token: string | null; problem?: string } {
  let mode: number;
  try {
    mode = statSync(file).mode;
  } catch {
    return { token: null };
  }
  if (process.platform !== "win32" && (mode & 0o077) !== 0) return { token: null, problem: `${file} can be read by others; run: chmod 600 ${file}` };
  const token = readFileSync(file, "utf8").trim();
  if (!token) return { token: null };
  if (!/^[\x21-\x7e]+$/.test(token)) return { token: null, problem: `${file} holds characters a token cannot have` };
  return { token };
}

/** A tool name, kept only if it looks like one. */
const toolName = (tool: string | undefined): string | null => (tool && /^[\w.:-]{1,64}$/.test(tool) ? tool : null);

/** The words for a waiting villager. A helper is named by the session that summoned it. `detailText` is used only when the config allows it. */
export function pushMessage(agent: Agent, parent: Agent | undefined, environmentName: string, detailText?: string): PushMessage {
  const villager = parent ? labelOf(parent) : labelOf(agent);
  const title = parent ? `A helper of ${villager} needs you` : `${villager} needs you`;
  const tool = toolName(agent.currentAction?.tool);
  const what = detailText ?? (tool ? `Permission for ${tool}` : "Waiting for your answer");
  return { title: title.slice(0, 100), body: `${what} · ${environmentName}`.slice(0, 300), villager, environment: environmentName };
}

/** The request for one message. ntfy takes JSON at its root with the topic inside, which keeps any name safe from header rules. */
export function buildRequest(config: PushConfig, token: string | null, message: PushMessage): { url: string; init: RequestInit } {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const init = { method: "POST", headers, redirect: "error" as const };
  if (config.preset === "ntfy") {
    const parts = config.url.pathname.split("/").filter(Boolean);
    const topic = decodeURIComponent(parts.pop()!);
    const root = new URL(`${parts.map((part) => `/${part}`).join("")}/`, config.url.origin);
    return { url: root.href, init: { ...init, body: JSON.stringify({ topic, title: message.title, message: message.body, tags: ["bell"], priority: 4 }) } };
  }
  return { url: config.url.href, init: { ...init, body: JSON.stringify({ event: "waiting", villager: message.villager, title: message.title, message: message.body, environment: message.environment }) } };
}

export type Send = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

export class Pusher {
  private lastSent = new Map<string, number>();
  private recent: number[] = [];

  constructor(
    readonly config: PushConfig,
    private token: string | null,
    private send: Send = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }),
    private log: (line: string) => void = (line) => console.error(line),
  ) {}

  /** Where messages go, as it may be shown: the kind and the host, never the topic or the token. */
  describe(): string {
    return `${this.config.preset} at ${this.config.url.host}${this.token ? ", with a token" : ""}`;
  }

  /**
   * Send a message about a villager, unless one went for it too recently.
   * `key` is the session, so a session and its helpers share one allowance.
   * Never throws; a failure is logged without the address's path or the token.
   */
  async notify(key: string, message: PushMessage, now: number, force = false): Promise<"sent" | "limited" | "failed"> {
    if (!force) {
      const last = this.lastSent.get(key);
      if (last !== undefined && now - last < this.config.everyMs) return "limited";
      this.recent = this.recent.filter((at) => now - at < 3600_000);
      if (this.recent.length >= HOURLY_CEILING) return "limited";
    }
    // Counted when tried, so a receiver that is down is not hammered either.
    this.lastSent.set(key, now);
    this.recent.push(now);
    const { url, init } = buildRequest(this.config, this.token, message);
    try {
      const answer = await this.send(url, init);
      if (answer.ok) return "sent";
      this.log(`push: ${this.config.url.host} answered ${answer.status}`);
    } catch (error) {
      // An error's message can repeat the address; only its kind is logged.
      const cause = (error as { cause?: { code?: unknown } }).cause;
      this.log(`push: could not reach ${this.config.url.host} (${typeof cause?.code === "string" ? cause.code : (error as Error).name})`);
    }
    return "failed";
  }

  /** A villager has left: its allowance can go. */
  forget(key: string): void {
    this.lastSent.delete(key);
  }
}

/** The "push" block of agentville.local.json, if the file has one. A file that cannot be read is reported by the environments' own loader. */
export function pushBlock(file = CONFIG_FILE): unknown {
  try {
    return (JSON.parse(readFileSync(file, "utf8")) as { push?: unknown })?.push;
  } catch {
    return undefined;
  }
}

/** The pusher the hub uses, from the config file's "push" block and the token file. Null when off. Problems are logged, and leave it off. */
export function loadPusher(raw: unknown, tokenFile = TOKEN_FILE, log: (line: string) => void = (line) => console.error(line)): Pusher | null {
  if (process.env.AGENTVILLE_PUSH === "0") return null;
  let config: PushConfig | null;
  try {
    config = parsePush(raw);
  } catch (error) {
    log(`agentville.local.json: ${(error as Error).message}; push messages are off`);
    return null;
  }
  if (!config) return null;
  const { token, problem } = readToken(tokenFile);
  if (problem) {
    log(`${problem}; push messages are off until then`);
    return null;
  }
  return new Pusher(config, token, undefined, log);
}
