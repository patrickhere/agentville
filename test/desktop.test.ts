import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { chromeCandidates, failureReason, notificationCommand, openCommand } from "../hub/desktop.ts";

const notice = { title: 'Bram (api) needs you', body: 'Needs permission: run "rm -rf build" \\ now · Work' };

test("on macOS a notification is an AppleScript with quotes and backslashes escaped", () => {
  const command = notificationCommand(notice, "darwin");
  assert.deepEqual(command, {
    file: "/usr/bin/osascript",
    args: ["-e", 'display notification "Needs permission: run \\"rm -rf build\\" \\\\ now · Work" with title "Bram (api) needs you" sound name "Glass"'],
  });
});

test("on Linux a notification is notify-send, with the title after -- and the body's markup escaped", () => {
  const command = notificationCommand({ title: "-n <b>Bram</b>", body: "a < b && c > d\nnext line" }, "linux");
  assert.equal(command?.file, "notify-send");
  const args = command!.args;
  assert.ok(args.includes("--app-name=Agentville"));
  const end = args.indexOf("--");
  assert.ok(end >= 0, "options end before the text");
  assert.deepEqual(args.slice(end + 1), ["-n <b>Bram</b>", "a &lt; b &amp;&amp; c &gt; d next line"]);
});

test("a notification's title and body are cut to the same lengths on every platform", () => {
  const long = { title: "t".repeat(300), body: "b".repeat(300) };
  const linux = notificationCommand(long, "linux")!.args;
  assert.equal(linux.at(-2)!.length, 100);
  assert.equal(linux.at(-1)!.length, 200);
  const mac = notificationCommand(long, "darwin")!.args[1]!;
  assert.ok(mac.includes(`"${"b".repeat(200)}"`) && !mac.includes("b".repeat(201)));
  assert.ok(mac.includes(`"${"t".repeat(100)}"`) && !mac.includes("t".repeat(101)));
});

test("where no notifier is known there is no command", () => {
  assert.equal(notificationCommand(notice, "win32"), null);
  assert.equal(notificationCommand(notice, "freebsd"), null);
});

test("a link is opened with open on macOS and xdg-open on Linux", () => {
  const url = "http://localhost:4747/#key=abc";
  assert.deepEqual(openCommand(url, "darwin"), { file: "open", args: [url] });
  assert.deepEqual(openCommand(url, "linux"), { file: "xdg-open", args: [url] });
  assert.equal(openCommand(url, "win32"), null);
});

test("Chrome is looked for where each platform keeps it, after AGENTVILLE_CHROME", () => {
  assert.deepEqual(chromeCandidates("darwin", {}), ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]);
  assert.deepEqual(chromeCandidates("linux", {}), ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"]);
  assert.equal(chromeCandidates("linux", { AGENTVILLE_CHROME: "/opt/chrome/chrome" })[0], "/opt/chrome/chrome");
  assert.deepEqual(chromeCandidates("win32", {}), []);
});

test("a failed opener is described without its arguments, which can hold the pairing key", () => {
  const key = "c897ac17bfbe3fd4feffd48d6deeae9f6a99b1280559b107";
  const link = `http://localhost:4747/#key=${key}`;
  const caught = (file: string, args: string[]): unknown => {
    try {
      execFileSync(file, args, { stdio: "ignore" });
    } catch (error) {
      return error;
    }
    assert.fail(`${file} was expected to fail`);
  };
  const missing = caught("agentville-no-such-opener", [link]);
  assert.equal(failureReason("agentville-no-such-opener", missing), "agentville-no-such-opener is not installed");
  // An opener that runs and fails is where node's own message gives the key away (xdg-open without a desktop).
  const failed = caught(process.execPath, ["-e", "process.exit(3)", link]);
  assert.ok(String((failed as Error).message).includes(key), "node's own message carries the arguments");
  assert.equal(failureReason("xdg-open", failed), "xdg-open exited with status 3");
  assert.equal(failureReason("xdg-open", {}), "xdg-open could not be run");
});
