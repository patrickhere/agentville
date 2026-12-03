import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Metrics, metricsAddress, serveMetrics, WAIT_BUCKETS } from "../hub/metrics.ts";
import type { Agent } from "../shared/events.ts";

function agent(id: string, extra: Partial<Agent> = {}): Agent {
  return {
    id,
    sessionId: id.split(":")[0]!,
    kind: id.includes(":") ? "subagent" : "main",
    agentType: "main",
    name: `${id} fix the "login" bug`,
    project: "secret-project",
    cwd: "/home/me/secret-project",
    parentId: null,
    status: "working",
    currentAction: { tool: "Bash", text: "rm -rf /home/me/secret-project/build", activity: null, startedAt: 0 },
    environment: "work",
    focus: null,
    nickname: "Bram",
    statusLine: "shipping it",
    task: "deploy with password hunter2",
    startedAt: 0,
    lastEventAt: 0,
    endedAt: null,
    ...extra,
  };
}

/** Each sample line as name{labels} -> value. */
function samples(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const at = line.lastIndexOf(" ");
    out.set(line.slice(0, at), Number(line.slice(at + 1)));
  }
  return out;
}

test("off unless a port is given; local by default", () => {
  assert.equal(metricsAddress({}), null);
  assert.equal(metricsAddress({ AGENTVILLE_METRICS_PORT: "0" }), null);
  assert.deepEqual(metricsAddress({ AGENTVILLE_METRICS_PORT: "9464" }), { host: "127.0.0.1", port: 9464 });
  assert.deepEqual(metricsAddress({ AGENTVILLE_METRICS_PORT: "9464", AGENTVILLE_METRICS_HOST: "0.0.0.0" }), { host: "0.0.0.0", port: 9464 });
  assert.throws(() => metricsAddress({ AGENTVILLE_METRICS_PORT: "nine" }), /port number/);
  assert.throws(() => metricsAddress({ AGENTVILLE_METRICS_PORT: "70000" }), /port number/);
  assert.throws(() => metricsAddress({ AGENTVILLE_METRICS_PORT: "9464", AGENTVILLE_METRICS_HOST: "evil.example.com" }), /IP address/);
});

test("sessions and subagents are counted by environment and state; residents and finished ones are not", () => {
  const metrics = new Metrics(["work", "home"]);
  const text = metrics.render(
    [
      agent("a"),
      agent("b", { status: "waiting" }),
      agent("c", { status: "idle", environment: "home" }),
      agent("d", { status: "done" }),
      agent("a:h1"),
      agent("a:h2", { status: "waiting" }),
      agent("mayor-work", { kind: "resident" }),
      agent("x", { environment: "unlisted" }),
    ],
    1_700_000_000_000,
  );
  const got = samples(text);
  assert.equal(got.get('agentville_sessions{environment="work",state="working"}'), 1);
  assert.equal(got.get('agentville_sessions{environment="work",state="waiting"}'), 1);
  assert.equal(got.get('agentville_sessions{environment="work",state="idle"}'), 0);
  assert.equal(got.get('agentville_sessions{environment="home",state="idle"}'), 1);
  assert.equal(got.get('agentville_subagents{environment="work",state="working"}'), 1);
  assert.equal(got.get('agentville_subagents{environment="work",state="waiting"}'), 1);
  assert.equal(got.get("agentville_hub_start_time_seconds"), 1_700_000_000);
  assert.ok(![...got.keys()].some((key) => key.includes("unlisted") || key.includes("done")));
});

test("no session text, names, projects or paths ever reach the output", () => {
  const metrics = new Metrics(["work", "BAD id\"}", "../etc"]);
  metrics.permissionAsked("work");
  metrics.permissionAsked("BAD id\"}");
  metrics.waitAnswered("work", 12);
  const text = metrics.render([agent("a"), agent("a:h"), agent("b", { status: "waiting" })], 0);
  for (const leak of ["secret-project", "/home", "hunter2", "login", "Bram", "shipping", "rm -rf", "Bash", "BAD", "../etc"]) assert.ok(!text.includes(leak), leak);
  // Every label is environment, state or le, with plain values.
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    assert.match(line, /^agentville_[a-z_]+(\{((environment|state|le)="([a-z0-9.-]+|\+Inf)",?)+\})? \d+(\.\d+)?$/, line);
  }
});

test("permission requests count up, per environment", () => {
  const metrics = new Metrics(["work", "home"]);
  metrics.permissionAsked("work");
  metrics.permissionAsked("work");
  metrics.permissionAsked("home");
  metrics.permissionAsked("nowhere");
  const got = samples(metrics.render([], 0));
  assert.equal(got.get('agentville_permission_requests_total{environment="work"}'), 2);
  assert.equal(got.get('agentville_permission_requests_total{environment="home"}'), 1);
});

test("time to answer is a cumulative histogram with a sum and a count", () => {
  const metrics = new Metrics(["work"]);
  for (const seconds of [3, 12, 45, 400, 7200]) metrics.waitAnswered("work", seconds);
  metrics.waitAnswered("work", Number.NaN);
  const got = samples(metrics.render([], 0));
  const bucket = (le: string) => got.get(`agentville_wait_answered_seconds_bucket{environment="work",le="${le}"}`);
  assert.equal(bucket("5"), 1);
  assert.equal(bucket("15"), 2);
  assert.equal(bucket("60"), 3);
  assert.equal(bucket("600"), 4);
  assert.equal(bucket("3600"), 4);
  assert.equal(bucket("+Inf"), 5);
  assert.equal(got.get('agentville_wait_answered_seconds_count{environment="work"}'), 5);
  assert.equal(got.get('agentville_wait_answered_seconds_sum{environment="work"}'), 3 + 12 + 45 + 400 + 7200);
  // Buckets never go down as le goes up.
  const counts = WAIT_BUCKETS.map((bound) => bucket(String(bound))!);
  assert.deepEqual(counts, [...counts].sort((a, b) => a - b));
});

test("every metric has HELP and TYPE, and the text ends with a newline", () => {
  const text = new Metrics(["work"]).render([], 0);
  for (const name of ["agentville_sessions", "agentville_subagents", "agentville_permission_requests_total", "agentville_wait_answered_seconds", "agentville_hub_start_time_seconds"]) {
    assert.ok(text.includes(`# HELP ${name} `), name);
    assert.ok(text.includes(`# TYPE ${name} `), name);
  }
  assert.ok(text.endsWith("\n"));
});

test("the server answers GET /metrics only, on loopback", async () => {
  const metrics = new Metrics(["work"]);
  metrics.permissionAsked("work");
  const server = await new Promise<ReturnType<typeof serveMetrics>>((resolve) => {
    const started = serveMetrics({ host: "127.0.0.1", port: 0 }, () => metrics.render([agent("a")], 0), () => resolve(started));
  });
  try {
    const address = server.address() as AddressInfo;
    assert.equal(address.address, "127.0.0.1");
    const base = `http://127.0.0.1:${address.port}`;
    const ok = await fetch(`${base}/metrics`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("content-type")!, /^text\/plain; version=0\.0\.4/);
    assert.match(await ok.text(), /agentville_permission_requests_total\{environment="work"\} 1/);
    assert.equal((await fetch(`${base}/metrics?x=1`)).status, 200);
    assert.equal((await fetch(`${base}/`)).status, 404);
    assert.equal((await fetch(`${base}/hooks`, { method: "POST", body: "{}" })).status, 404);
    assert.equal((await fetch(`${base}/metrics`, { method: "POST", body: "{}" })).status, 405);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
