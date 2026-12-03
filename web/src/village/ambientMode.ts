// Ambient mode: the village on a screen nobody touches (a photo frame, a wall
// tablet, a spare monitor). `/?ambient` hides everything you would click and
// lets the camera look after itself. The choices live here, apart from the
// page, so they can be tested without a browser.

import type { Agent } from "../../../shared/events.ts";

export interface AmbientOptions {
  /** How long the camera stays with one busy villager before moving on. */
  dwellMs: number;
  /** Hours (start, end) the screen dims unless someone is waiting on you; null for never. */
  quiet: [number, number] | null;
}

const DEFAULT_DWELL_S = 20;
const DEFAULT_QUIET: [number, number] = [23, 7];

/** `?ambient`, `?ambient&dwell=30&quiet=22-6`, `quiet=off`. Null when ambient mode is not asked for. */
export function ambientOptions(query: URLSearchParams): AmbientOptions | null {
  if (!query.has("ambient")) return null;
  const dwell = Number(query.get("dwell"));
  const quietText = query.get("quiet");
  let quiet: [number, number] | null = DEFAULT_QUIET;
  if (quietText === "off") quiet = null;
  else if (quietText) {
    const match = /^(\d{1,2})-(\d{1,2})$/.exec(quietText);
    const start = match ? Number(match[1]) : NaN;
    const end = match ? Number(match[2]) : NaN;
    if (start >= 0 && start < 24 && end >= 0 && end < 24 && start !== end) quiet = [start, end];
  }
  return { dwellMs: (Number.isFinite(dwell) && dwell >= 5 && dwell <= 600 ? dwell : DEFAULT_DWELL_S) * 1000, quiet };
}

/** Whether an hour falls in the quiet hours; the range may run past midnight (23-7). */
export function isQuiet(hour: number, quiet: [number, number] | null): boolean {
  if (!quiet) return false;
  const [start, end] = quiet;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

type Seen = Pick<Agent, "id" | "sessionId" | "kind" | "status" | "startedAt">;

/**
 * Who the camera should be with. Whoever has waited on you longest comes first,
 * and stays until answered; a helper waiting counts for the villager it works
 * for. Otherwise the busy villagers take turns, each for `dwellMs`. With nobody
 * busy, null: the whole village.
 */
export function ambientFocus(agents: Seen[], current: string | null, since: number, now: number, dwellMs: number): string | null {
  const mains = agents.filter((agent) => agent.kind === "main");
  const helperWaiting = new Set(agents.filter((agent) => agent.kind === "subagent" && agent.status === "waiting").map((agent) => agent.sessionId));
  const waiting = mains.filter((agent) => agent.status === "waiting" || helperWaiting.has(agent.sessionId)).sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id));
  if (waiting.some((agent) => agent.id === current)) return current;
  if (waiting.length > 0) return waiting[0]!.id;
  const working = mains.filter((agent) => agent.status === "working").sort((a, b) => a.id.localeCompare(b.id));
  if (working.length === 0) return null;
  const at = working.findIndex((agent) => agent.id === current);
  if (at === -1) return working[0]!.id;
  if (now - since < dwellMs) return current;
  return working[(at + 1) % working.length]!.id;
}
