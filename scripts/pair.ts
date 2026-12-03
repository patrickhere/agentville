// Pairs a browser with the hub: opens the village with the key that lets the
// page answer, approve and change things. The key is not printed, so it does
// not end up in a terminal's scrollback or a pasted log.
//
//   npm run pair

import { execFileSync } from "node:child_process";
import { HUB_PORT } from "../shared/events.ts";
import { openCommand } from "../hub/desktop.ts";
import { KEY_FILE, loadKey, pairingLink } from "../hub/pageKey.ts";

const opener = openCommand(pairingLink(HUB_PORT, loadKey()));
try {
  if (!opener) throw new Error(`no way to open a browser is known on ${process.platform}`);
  execFileSync(opener.file, opener.args, { stdio: "ignore" });
  console.log("Opened the village in your default browser. That browser can now answer and approve.");
} catch (error) {
  // Still without printing the key: say where it is and what to do with it.
  console.error(`Could not open a browser (${(error as Error).message}).`);
  console.error(`Open http://localhost:${HUB_PORT}/#key=<the key> yourself, where <the key> is the contents of ${KEY_FILE}.`);
  process.exit(1);
}
