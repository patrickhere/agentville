import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildRequest, HOURLY_CEILING, loadPusher, parsePush, pushMessage, Pusher, readToken } from "../hub/push.ts";
import type { Agent } from "../shared/events.ts";

const TOKEN = "tk_secret_0123456789abcdef";

function agent(id: string, extra: Partial<Agent> = {}): Agent {
  return {
    id,
    sessionId: id.split(":")[0]!,
    kind: "main",
    agentType: "main",
    name: `${id}-session`,
    project: "api",
    cwd: "/home/me/secret-project",
    parentId: null,
    status: "waiting",
    currentAction: { tool: "Bash", text: "Running rm -rf /home/me/secret-project/build", activity: null, startedAt: 0 },
    environment: "work",
    focus: null,
    nickname: "Bram",
    statusLine: null,
    task: "deploy the thing with password hunter2",
    startedAt: 0,
    lastEventAt: 0,
    endedAt: null,
    ...extra,
  };
}

interface Heard {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

/** A fake receiver on loopback that records what reaches it. */
async function receiver(status = 200): Promise<{ url: string; heard: Heard[]; close: () => void }> {
  const heard: Heard[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      heard.push({ method: req.method!, url: req.url!, headers: req.headers, body });
      res.writeHead(status).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    heard,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

test("off unless there is a push block", () => {
  assert.equal(parsePush(undefined), null);
  assert.equal(parsePush({ url: "https://ntfy.sh/t", enabled: false }), null);
  const lines: string[] = [];
  assert.equal(loadPusher(undefined, "/nonexistent", (line) => lines.push(line)), null);
  assert.deepEqual(lines, []);
});

test("the address must be https, or http to this machine, and hold no credentials", () => {
  assert.throws(() => parsePush({ url: "http://ntfy.example.com/t" }), /https/);
  assert.throws(() => parsePush({ url: "http://10.1.0.5/t" }), /https/);
  assert.throws(() => parsePush({ url: "https://user:pw@ntfy.sh/t" }), /user name or password/);
  assert.throws(() => parsePush({ preset: "ntfy", url: "https://ntfy.sh/" }), /topic/);
  assert.throws(() => parsePush({ url: "https://ntfy.sh/t", colour: "red" }), /no setting called "colour"/);
  assert.throws(() => parsePush({ url: "https://ntfy.sh/t", everyMinutes: 0 }), /everyMinutes/);
  assert.equal(parsePush({ url: "http://127.0.0.1:9/t" })?.preset, "webhook");
  assert.equal(parsePush({ preset: "ntfy", url: "https://ntfy.sh/t" })?.everyMs, 10 * 60_000);
});

test("a bad push block leaves push off and says why, without the address", () => {
  const lines: string[] = [];
  assert.equal(loadPusher({ url: "http://ntfy.example.com/hidden-topic" }, "/nonexistent", (line) => lines.push(line)), null);
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /push messages are off/);
  assert.doesNotMatch(lines[0]!, /hidden-topic/);
});

test("the message is the name, 'needs you' and a short line: no paths, commands or prompts", () => {
  const message = pushMessage(agent("s1"), undefined, "Work");
  assert.equal(message.title, "Bram needs you");
  assert.equal(message.body, "Permission for Bash · Work");
  const all = JSON.stringify(message);
  for (const leak of ["secret-project", "rm -rf", "hunter2", "/home"]) assert.ok(!all.includes(leak), leak);
  const helper = pushMessage(agent("s1:h", { kind: "subagent", nickname: null }), agent("s1"), "Work");
  assert.equal(helper.title, "A helper of Bram needs you");
  const asking = pushMessage(agent("s1", { currentAction: null }), undefined, "Work");
  assert.equal(asking.body, "Waiting for your answer · Work");
  const odd = pushMessage(agent("s1", { currentAction: { tool: "Bash; curl evil", text: "", activity: null, startedAt: 0 } }), undefined, "Work");
  assert.equal(odd.body, "Waiting for your answer · Work", "a tool name that does not look like one is left out");
  assert.equal(pushMessage(agent("s1"), undefined, "Work", "Needs permission: rm -rf build").body, "Needs permission: rm -rf build · Work", "detail only when passed in");
});

test("ntfy: JSON to the server's root, topic inside, token as a bearer", () => {
  const config = parsePush({ preset: "ntfy", url: "https://ntfy.example.com/sub/my-topic" })!;
  const { url, init } = buildRequest(config, TOKEN, pushMessage(agent("s1"), undefined, "Work"));
  assert.equal(url, "https://ntfy.example.com/sub/");
  assert.equal(init.redirect, "error", "a redirect never carries the token elsewhere");
  assert.equal((init.headers as Record<string, string>).authorization, `Bearer ${TOKEN}`);
  const body = JSON.parse(init.body as string);
  assert.deepEqual(body, { topic: "my-topic", title: "Bram needs you", message: "Permission for Bash · Work", tags: ["bell"], priority: 4 });
});

test("a fake ntfy receives one message per villager, with the token, and nothing more", async () => {
  const fake = await receiver();
  try {
    const lines: string[] = [];
    const pusher = new Pusher(parsePush({ preset: "ntfy", url: `${fake.url}/topic-x`, everyMinutes: 10 })!, TOKEN, undefined, (line) => lines.push(line));
    const message = pushMessage(agent("s1"), undefined, "Work");
    assert.equal(await pusher.notify("s1", message, 0), "sent");
    assert.equal(await pusher.notify("s1", message, 60_000), "limited", "the same villager again within ten minutes");
    assert.equal(await pusher.notify("s2", pushMessage(agent("s2", { nickname: "Ivy" }), undefined, "Work"), 60_000), "sent", "another villager has its own allowance");
    assert.equal(await pusher.notify("s1", message, 10 * 60_000), "sent", "and the first may go again after ten minutes");
    assert.equal(fake.heard.length, 3);
    assert.equal(fake.heard[0]!.method, "POST");
    assert.equal(fake.heard[0]!.url, "/");
    assert.equal(fake.heard[0]!.headers.authorization, `Bearer ${TOKEN}`);
    assert.equal(JSON.parse(fake.heard[0]!.body).topic, "topic-x");
    assert.equal(JSON.parse(fake.heard[1]!.body).title, "Ivy needs you");
    assert.deepEqual(lines, []);
  } finally {
    fake.close();
  }
});

test("a generic webhook gets plain JSON, and no auth header without a token", async () => {
  const fake = await receiver();
  try {
    const pusher = new Pusher(parsePush({ url: `${fake.url}/hooks/agentville` })!, null);
    assert.equal(await pusher.notify("s1", pushMessage(agent("s1"), undefined, "Work"), 0), "sent");
    assert.equal(fake.heard[0]!.url, "/hooks/agentville");
    assert.equal(fake.heard[0]!.headers.authorization, undefined);
    assert.deepEqual(JSON.parse(fake.heard[0]!.body), { event: "waiting", villager: "Bram", title: "Bram needs you", message: "Permission for Bash · Work", environment: "Work" });
  } finally {
    fake.close();
  }
});

test("failures are logged by host and status only: never the token or the topic", async () => {
  const fake = await receiver(401);
  const lines: string[] = [];
  try {
    const pusher = new Pusher(parsePush({ preset: "ntfy", url: `${fake.url}/private-topic` })!, TOKEN, undefined, (line) => lines.push(line));
    assert.equal(await pusher.notify("s1", pushMessage(agent("s1"), undefined, "Work"), 0), "failed");
    assert.equal(await pusher.notify("s1", pushMessage(agent("s1"), undefined, "Work"), 1000), "limited", "a failure still counts, so a down receiver is not hammered");
  } finally {
    fake.close();
  }
  // Nothing listens here any more: a connection error.
  const gone = new Pusher(parsePush({ preset: "ntfy", url: `${fake.url}/private-topic` })!, TOKEN, undefined, (line) => lines.push(line));
  assert.equal(await gone.notify("s1", pushMessage(agent("s1"), undefined, "Work"), 0), "failed");
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /answered 401/);
  assert.match(lines[1]!, /could not reach 127\.0\.0\.1:\d+ \(ECONNREFUSED\)/);
  for (const line of lines) {
    assert.ok(!line.includes(TOKEN), "token in a log line");
    assert.ok(!line.includes("private-topic"), "topic in a log line");
  }
});

test("a redirect is refused, so the token never follows it", async () => {
  const elsewhere = await receiver();
  const redirector = createServer((_req, res) => res.writeHead(307, { location: `${elsewhere.url}/stolen` }).end());
  await new Promise<void>((resolve) => redirector.listen(0, "127.0.0.1", resolve));
  try {
    const port = (redirector.address() as AddressInfo).port;
    const pusher = new Pusher(parsePush({ url: `http://127.0.0.1:${port}/hook` })!, TOKEN, undefined, () => {});
    assert.equal(await pusher.notify("s1", pushMessage(agent("s1"), undefined, "Work"), 0), "failed");
    assert.equal(elsewhere.heard.length, 0);
  } finally {
    redirector.close();
    redirector.closeAllConnections();
    elsewhere.close();
  }
});

test("however many villagers wait, at most HOURLY_CEILING messages an hour", async () => {
  let sent = 0;
  const pusher = new Pusher(parsePush({ url: "https://example.com/hook", everyMinutes: 1 })!, null, async () => {
    sent += 1;
    return { ok: true, status: 200 };
  });
  for (let i = 0; i < HOURLY_CEILING + 10; i += 1) await pusher.notify(`s${i}`, pushMessage(agent(`s${i}`), undefined, "Work"), i * 1000);
  assert.equal(sent, HOURLY_CEILING);
  assert.equal(await pusher.notify("late", pushMessage(agent("late"), undefined, "Work"), 3700_000), "sent", "an hour on, room again");
});

test("the token file must be yours alone, or nothing is sent", () => {
  const dir = mkdtempSync(join(tmpdir(), "push-"));
  const file = join(dir, "push-token");
  assert.deepEqual(readToken(file), { token: null });
  writeFileSync(file, `${TOKEN}\n`, { mode: 0o644 });
  chmodSync(file, 0o644);
  const loose = readToken(file);
  assert.equal(loose.token, null);
  assert.match(loose.problem!, /chmod 600/);
  const lines: string[] = [];
  assert.equal(loadPusher({ url: "https://ntfy.sh/t", preset: "ntfy" }, file, (line) => lines.push(line)), null, "push stays off");
  assert.ok(!lines.join("\n").includes(TOKEN));
  chmodSync(file, 0o600);
  assert.equal(readToken(file).token, TOKEN);
  const pusher = loadPusher({ url: "https://ntfy.sh/t", preset: "ntfy" }, file)!;
  assert.equal(pusher.describe(), "ntfy at ntfy.sh, with a token");
  assert.ok(!pusher.describe().includes(TOKEN));
});

test("AGENTVILLE_PUSH=0 switches it off whatever the file says", () => {
  process.env.AGENTVILLE_PUSH = "0";
  try {
    assert.equal(loadPusher({ url: "https://ntfy.sh/t", preset: "ntfy" }, "/nonexistent"), null);
  } finally {
    delete process.env.AGENTVILLE_PUSH;
  }
});
