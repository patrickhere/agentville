import assert from "node:assert/strict";
import { test } from "node:test";
import { servicePath, stableNode, systemdWord, unitFile, unitPath } from "../hub/loginService.ts";

test("on NixOS the unit runs node through a profile's link, not a store path that garbage collection removes", () => {
  const store = "/nix/store/abc-nodejs-22.23.5/bin/node";
  const links: Record<string, string> = {
    [store]: store,
    "/run/current-system/sw/bin/node": store,
    "/etc/profiles/per-user/ana/bin/node": "/nix/store/old-nodejs-20/bin/node",
  };
  const realpath = (file: string): string | null => links[file] ?? null;
  const path = "/nix/store/abc-nodejs-22.23.5/bin:/etc/profiles/per-user/ana/bin:/run/current-system/sw/bin";
  assert.deepEqual(stableNode(store, path, realpath), { node: "/run/current-system/sw/bin/node", transient: false });
  // Only in nix-shell: nothing outside the store is this node, so it is used, and flagged.
  assert.deepEqual(stableNode(store, "/nix/store/abc-nodejs-22.23.5/bin:/run/wrappers/bin", realpath), { node: store, transient: true });
  // Anywhere else the running node's path is kept as it is.
  assert.deepEqual(stableNode("/opt/node/bin/node", path, realpath), { node: "/opt/node/bin/node", transient: false });
});

test("the unit goes in the user's systemd folder, honouring an absolute XDG_CONFIG_HOME", () => {
  assert.equal(unitPath({}, "/home/ana"), "/home/ana/.config/systemd/user/agentville.service");
  assert.equal(unitPath({ XDG_CONFIG_HOME: "/data/cfg" }, "/home/ana"), "/data/cfg/systemd/user/agentville.service");
  // The spec says a relative XDG_CONFIG_HOME is to be ignored.
  assert.equal(unitPath({ XDG_CONFIG_HOME: "cfg" }, "/home/ana"), "/home/ana/.config/systemd/user/agentville.service");
});

test("the hub's PATH starts with node's folder and leaves out what npm added for the script", () => {
  const npmPath = [
    "/home/ana/agentville/node_modules/.bin",
    "/home/ana/node_modules/.bin",
    "/nix/store/abc-nodejs-22/lib/node_modules/npm/node_modules/@npmcli/run-script/lib/node-gyp-bin",
    "/run/current-system/sw/bin",
    "/home/ana/.local/bin",
    "/nix/store/abc-nodejs-22/bin",
  ].join(":");
  assert.equal(servicePath(npmPath, "/nix/store/abc-nodejs-22/bin"), "/nix/store/abc-nodejs-22/bin:/run/current-system/sw/bin:/home/ana/.local/bin");
  assert.equal(servicePath(undefined, "/opt/node/bin"), "/opt/node/bin");
});

test("store folders from nix-shell are left out of the hub's PATH, profile folders kept", () => {
  const shell = ["/nix/store/x-bash-interactive-5.3/bin", "/nix/store/y-coreutils-9.11/bin", "/run/wrappers/bin", "/home/ana/.nix-profile/bin", "/etc/profiles/per-user/ana/bin", "/run/current-system/sw/bin", "relative/bin"].join(":");
  assert.equal(servicePath(shell, "/home/ana/.nix-profile/bin"), "/home/ana/.nix-profile/bin:/run/wrappers/bin:/etc/profiles/per-user/ana/bin:/run/current-system/sw/bin");
});

test("words in the unit are quoted, with % doubled, and control characters refused", () => {
  assert.equal(systemdWord("/home/ana/my agents/100%"), '"/home/ana/my agents/100%%"');
  assert.equal(systemdWord('a"b\\c'), '"a\\"b\\\\c"');
  assert.throws(() => systemdWord("a\nb"));
});

test("the unit runs the hub with the node found at install time, from full paths only", () => {
  const text = unitFile({ node: "/nix/store/abc-nodejs-22/bin/node", repoRoot: "/home/ana/agentville", path: "/nix/store/abc-nodejs-22/bin:/run/current-system/sw/bin", port: "4800" });
  assert.match(text, /^ExecStart="\/nix\/store\/abc-nodejs-22\/bin\/node" --import tsx "\/home\/ana\/agentville\/hub\/index\.ts"$/m);
  // systemd refuses a quoted WorkingDirectory ("path is not absolute"), so it is written bare.
  assert.match(text, /^WorkingDirectory=\/home\/ana\/agentville$/m);
  assert.match(unitFile({ node: "/n/node", repoRoot: "/home/ana/my 100% agents", path: "/n" }), /^WorkingDirectory=\/home\/ana\/my 100%% agents$/m);
  assert.match(text, /^Environment="PATH=\/nix\/store\/abc-nodejs-22\/bin:\/run\/current-system\/sw\/bin"$/m);
  assert.match(text, /^Environment="AGENTVILLE_PORT=4800"$/m);
  assert.match(text, /^WantedBy=default\.target$/m);
  assert.doesNotMatch(text, /\/usr\/bin/);
  assert.doesNotMatch(unitFile({ node: "/opt/node/bin/node", repoRoot: "/r", path: "/opt/node/bin" }), /AGENTVILLE_PORT/);
  assert.throws(() => unitFile({ node: "node", repoRoot: "/r", path: "" }));
});
