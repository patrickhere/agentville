// Numbers about the village for Prometheus. Off unless switched on.
//
//   AGENTVILLE_METRICS_PORT=9464 npm start
//
// serves /metrics on 127.0.0.1:9464, a port of its own, apart from the
// village. AGENTVILLE_METRICS_HOST=0.0.0.0 (or one address) lets a Prometheus on
// another machine scrape it; nothing else is served there, and it never
// answers or changes anything.
//
// Only counts. The labels are the environment's id (from agentville.local.json),
// the state (working, waiting, idle) and nothing else: no session names,
// prompts, projects, folders or tool input.

import { createServer, type Server } from "node:http";
import type { Agent, AgentStatus } from "../shared/events.ts";

/** Seconds a villager waited on the user before being answered. */
export const WAIT_BUCKETS = [5, 15, 30, 60, 120, 300, 600, 1800, 3600];
const STATES: AgentStatus[] = ["working", "waiting", "idle"];
/** An environment id as agentville.local.json allows it; anything else is never put in a label. */
const PLAIN_ID = /^[a-z0-9-]{1,64}$/;

export interface MetricsAddress {
  host: string;
  port: number;
}

/** Where to serve, from the environment. Null when off. Throws saying what is wrong. */
export function metricsAddress(env: NodeJS.ProcessEnv = process.env): MetricsAddress | null {
  const rawPort = env.AGENTVILLE_METRICS_PORT;
  if (rawPort === undefined || rawPort === "" || rawPort === "0") return null;
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("AGENTVILLE_METRICS_PORT must be a port number");
  const host = env.AGENTVILLE_METRICS_HOST || "127.0.0.1";
  if (!/^[0-9a-fA-F.:]+$/.test(host) && host !== "localhost") throw new Error("AGENTVILLE_METRICS_HOST must be an IP address");
  return { host, port };
}

interface Histogram {
  counts: number[];
  sum: number;
  count: number;
}

export class Metrics {
  private permissions = new Map<string, number>();
  private waits = new Map<string, Histogram>();

  constructor(private environmentIds: string[]) {
    this.environmentIds = environmentIds.filter((id) => PLAIN_ID.test(id));
  }

  private known(environment: string): boolean {
    return this.environmentIds.includes(environment);
  }

  /** A session asked for permission to use a tool. */
  permissionAsked(environment: string): void {
    if (this.known(environment)) this.permissions.set(environment, (this.permissions.get(environment) ?? 0) + 1);
  }

  /** A villager stopped waiting on the user (was answered) after this many seconds. */
  waitAnswered(environment: string, seconds: number): void {
    if (!this.known(environment) || !(seconds >= 0)) return;
    const histogram = this.waits.get(environment) ?? { counts: WAIT_BUCKETS.map(() => 0), sum: 0, count: 0 };
    WAIT_BUCKETS.forEach((bound, index) => {
      if (seconds <= bound) histogram.counts[index]! += 1;
    });
    histogram.sum += seconds;
    histogram.count += 1;
    this.waits.set(environment, histogram);
  }

  /** The Prometheus text format, for the villagers in the village now. Permanent residents are not counted. */
  render(agents: Iterable<Agent>, startedAt: number): string {
    const sessions = new Map<string, number>();
    const helpers = new Map<string, number>();
    for (const agent of agents) {
      if (!this.known(agent.environment) || !STATES.includes(agent.status)) continue;
      const tally = agent.kind === "main" ? sessions : agent.kind === "subagent" ? helpers : null;
      if (!tally) continue;
      const key = `${agent.environment}\n${agent.status}`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    const lines: string[] = [];
    const head = (name: string, type: string, help: string): void => void lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    const byState = (name: string, tally: Map<string, number>): void => {
      for (const environment of this.environmentIds) {
        for (const state of STATES) lines.push(`${name}{environment="${environment}",state="${state}"} ${tally.get(`${environment}\n${state}`) ?? 0}`);
      }
    };
    head("agentville_sessions", "gauge", "Claude Code sessions in the village, by state.");
    byState("agentville_sessions", sessions);
    head("agentville_subagents", "gauge", "Subagents (helpers) in the village, by state.");
    byState("agentville_subagents", helpers);
    head("agentville_permission_requests_total", "counter", "Requests for permission to use a tool, since the hub started.");
    for (const environment of this.environmentIds) lines.push(`agentville_permission_requests_total{environment="${environment}"} ${this.permissions.get(environment) ?? 0}`);
    head("agentville_wait_answered_seconds", "histogram", "How long a villager waited on you before it was answered.");
    for (const environment of this.environmentIds) {
      const histogram = this.waits.get(environment) ?? { counts: WAIT_BUCKETS.map(() => 0), sum: 0, count: 0 };
      WAIT_BUCKETS.forEach((bound, index) => lines.push(`agentville_wait_answered_seconds_bucket{environment="${environment}",le="${bound}"} ${histogram.counts[index]}`));
      lines.push(`agentville_wait_answered_seconds_bucket{environment="${environment}",le="+Inf"} ${histogram.count}`);
      lines.push(`agentville_wait_answered_seconds_sum{environment="${environment}"} ${histogram.sum}`);
      lines.push(`agentville_wait_answered_seconds_count{environment="${environment}"} ${histogram.count}`);
    }
    head("agentville_hub_start_time_seconds", "gauge", "When the hub started, in Unix seconds.");
    lines.push(`agentville_hub_start_time_seconds ${Math.floor(startedAt / 1000)}`);
    return `${lines.join("\n")}\n`;
  }
}

/** Serve GET /metrics and nothing else. */
export function serveMetrics(address: MetricsAddress, body: () => string, onListening?: () => void): Server {
  const server = createServer((req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== "/metrics") return void res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    if (req.method !== "GET" && req.method !== "HEAD") return void res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain" }).end("Method not allowed");
    const text = body();
    res.writeHead(200, { "content-type": "text/plain; version=0.0.4; charset=utf-8", "cache-control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : text);
  });
  server.on("error", (error: NodeJS.ErrnoException) => console.error(`metrics: could not listen on ${address.host}:${address.port} (${error.code ?? error.message})`));
  server.listen(address.port, address.host, onListening);
  return server;
}
