// Starting the hub at login on Linux, as a systemd user service. Writing the
// unit is pure and tested here; scripts/service.ts installs and removes it.
//
// Everything the unit runs is written as a full path found at install time:
// the node that ran the installer, and this folder. Nothing assumes /usr/bin,
// so it works the same on NixOS and with node from a version manager.

import { join } from "node:path";

export const SERVICE_NAME = "agentville.service";

/** Where systemd looks for a user's own units. */
export function unitPath(env: NodeJS.ProcessEnv, home: string): string {
  const config = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.startsWith("/") ? env.XDG_CONFIG_HOME : join(home, ".config");
  return join(config, "systemd", "user", SERVICE_NAME);
}

/**
 * A PATH for the hub: the one the installer ran with, minus the entries npm
 * adds for its own scripts, with node's own folder first. The hub runs `claude`
 * (for the residents), `ps` and `notify-send` from it, as it would from a terminal.
 * Folders inside /nix/store are left out too: inside nix-shell there are dozens,
 * and they are gone after the next garbage collection. A NixOS user's own
 * programs are reached through their profile folders, which are kept.
 */
export function servicePath(path: string | undefined, nodeDir: string): string {
  const kept = (path ?? "")
    .split(":")
    .filter((entry) => entry.startsWith("/") && !/node_modules[/]\.bin$/.test(entry) && !entry.includes("/node_modules/@npmcli/run-script/") && !entry.startsWith("/nix/store/"));
  return [...new Set([nodeDir, ...kept])].join(":");
}

function plain(text: string): string {
  if (/[\u0000-\u001f]/.test(text)) throw new Error(`cannot put a control character in a systemd unit: ${JSON.stringify(text)}`);
  return text;
}

/**
 * The path the unit should run node by. The running node's own path can be one
 * that does not last: on NixOS it is in /nix/store, where a node from
 * `nix-shell` is removed by the next garbage collection and an installed one
 * changes on every upgrade. So if a folder on the PATH outside the store has a
 * `node` that is this same file (a profile's link to it), that link is used.
 * `realpath` is passed in so this can be tested without the file system.
 */
export function stableNode(execPath: string, path: string | undefined, realpath: (file: string) => string | null): { node: string; transient: boolean } {
  const target = realpath(execPath) ?? execPath;
  const inStore = (file: string): boolean => file.startsWith("/nix/store/");
  if (!inStore(execPath)) return { node: execPath, transient: false };
  for (const dir of (path ?? "").split(":")) {
    if (!dir.startsWith("/") || inStore(dir)) continue;
    const candidate = join(dir, "node");
    if (realpath(candidate) === target) return { node: candidate, transient: false };
  }
  return { node: execPath, transient: true };
}

/** One word for a systemd command line or Environment=: quoted, with % doubled so systemd does not expand it. */
export function systemdWord(text: string): string {
  return `"${plain(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%")}"`;
}

/** A path setting such as WorkingDirectory=: taken literally to the end of the line, so not quoted; only % is doubled. */
export function systemdPath(path: string): string {
  return plain(path).replace(/%/g, "%%");
}

export interface UnitOptions {
  /** The node binary, as a full path (process.execPath). */
  node: string;
  /** This repository's folder. */
  repoRoot: string;
  /** PATH for the hub, from servicePath. */
  path: string;
  /** AGENTVILLE_PORT, if the user set one. */
  port?: string;
}

/** The unit file's text. */
export function unitFile({ node, repoRoot, path, port }: UnitOptions): string {
  if (!node.startsWith("/") || !repoRoot.startsWith("/")) throw new Error("node and the repository must be full paths");
  const environment = [`Environment=${systemdWord(`PATH=${path}`)}`, ...(port ? [`Environment=${systemdWord(`AGENTVILLE_PORT=${port}`)}`] : [])];
  return [
    "# Written by `npm run service -- install` in Agentville. Remove with `npm run service -- uninstall`.",
    "[Unit]",
    "Description=Agentville hub (the village of your Claude Code agents)",
    "",
    "[Service]",
    "Type=simple",
    `WorkingDirectory=${systemdPath(repoRoot)}`,
    ...environment,
    // tsx as a loader, the same way `npm start` runs the hub, but without npm in between.
    `ExecStart=${systemdWord(node)} --import tsx ${systemdWord(join(repoRoot, "hub", "index.ts"))}`,
    "Restart=on-failure",
    "RestartSec=5",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}
