// Noticing when a villager is waiting on the user, and telling them. No AI:
// this has to be immediate and dependable. The watching is pure and tested;
// only `showNotification` touches the desktop, with the command desktop.ts picks.

import { execFile } from "node:child_process";
import type { Agent } from "../shared/events.ts";
import { labelOf } from "../shared/names.ts";
import { notificationCommand } from "./desktop.ts";

/** A wait must last this long before the user is told: most permission requests are answered at once. */
export const NOTIFY_AFTER_MS = 4_000;

export interface WaitChange {
  type: "started" | "ended";
  agent: Agent;
  /** For "ended": how long it waited, in seconds. */
  seconds: number;
}

interface Wait {
  since: number;
  agent: Agent;
  notified: boolean;
}

/** Follows each agent in and out of "waiting". */
export class WaitWatch {
  private waits = new Map<string, Wait>();

  /** Tell it about an agent's latest state. Returns a change if a wait began or ended. */
  observe(agent: Agent, now: number): WaitChange | null {
    const wait = this.waits.get(agent.id);
    if (agent.status === "waiting") {
      if (wait) {
        wait.agent = agent;
        return null;
      }
      this.waits.set(agent.id, { since: now, agent, notified: false });
      return { type: "started", agent, seconds: 0 };
    }
    if (!wait) return null;
    this.waits.delete(agent.id);
    return { type: "ended", agent, seconds: Math.round((now - wait.since) / 1000) };
  }

  /** An agent has left the village. */
  forget(agentId: string, now: number): WaitChange | null {
    const wait = this.waits.get(agentId);
    if (!wait) return null;
    this.waits.delete(agentId);
    return { type: "ended", agent: wait.agent, seconds: Math.round((now - wait.since) / 1000) };
  }

  /** Waits that have lasted long enough to tell the user about, each returned once. */
  due(now: number): Agent[] {
    const ready: Agent[] = [];
    for (const wait of this.waits.values()) {
      if (wait.notified || now - wait.since < NOTIFY_AFTER_MS) continue;
      wait.notified = true;
      ready.push(wait.agent);
    }
    return ready;
  }

  /** How long each waiting agent has been waiting, in ms. */
  waiting(now: number): Array<{ agent: Agent; forMs: number }> {
    return [...this.waits.values()].map((wait) => ({ agent: wait.agent, forMs: now - wait.since }));
  }
}

export interface Notice {
  title: string;
  body: string;
}

/** The wording for a waiting agent. A helper is described by the session that summoned it. */
export function waitingNotice(agent: Agent, parent: Agent | undefined, environmentName: string, reason?: string): Notice {
  const who = parent ?? agent;
  const project = who.project ? ` (${who.project})` : "";
  const helper = parent ? `A helper of ${labelOf(parent)}` : labelOf(agent);
  const what = reason ?? agent.currentAction?.text ?? "Waiting for your answer";
  return { title: `${helper}${project} needs you`, body: `${what} · ${environmentName}` };
}

/** Set once the notifier turns out not to be installed, so the hub says so once rather than on every wait. */
let notifierMissing = false;

/** Raise a desktop notification (macOS, or Linux with notify-send). Does nothing elsewhere, and never throws. */
export function showNotification(notice: Notice): void {
  if (notifierMissing || process.env.AGENTVILLE_NOTIFY === "0") return;
  const command = notificationCommand(notice);
  if (!command) return;
  execFile(command.file, command.args, { timeout: 5000 }, (error) => {
    if (!error) return;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      // Several waits can fall due together, so more than one attempt may fail this way.
      if (notifierMissing) return;
      notifierMissing = true;
      console.error(`notification: ${command.file} was not found, so there will be no desktop notifications. Install it (on Linux, the libnotify package), or set AGENTVILLE_NOTIFY=0 to silence this.`);
      return;
    }
    console.error("notification:", error.message);
  });
}
