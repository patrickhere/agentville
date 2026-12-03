// Push messages to a phone: keep the token, and try the setup.
//
//   npm run push -- token     reads a token from the terminal (it is not shown) into data/push-token
//   npm run push -- test      sends one test message with the settings in agentville.local.json
//
// The token is never printed. See hub/push.ts for the settings.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { stdin } from "node:process";
import { loadPusher, pushBlock, TOKEN_FILE } from "../hub/push.ts";

const command = process.argv[2];

async function readSecret(): Promise<string> {
  if (stdin.isTTY) {
    process.stdout.write("Token (not shown; Enter to finish): ");
    stdin.setRawMode(true);
  }
  let text = "";
  for await (const chunk of stdin) {
    text += chunk.toString();
    if (stdin.isTTY && /[\r\n\u0003]/.test(text)) break;
  }
  if (stdin.isTTY) {
    stdin.setRawMode(false);
    process.stdout.write("\n");
    if (text.includes("\u0003")) process.exit(130);
  }
  return text.split(/[\r\n]/)[0]!.trim();
}

if (command === "token") {
  const token = await readSecret();
  if (!/^[\x21-\x7e]+$/.test(token)) {
    console.error("That is not a token (empty, or with spaces or other characters). Nothing was saved.");
    process.exit(1);
  }
  mkdirSync(dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(TOKEN_FILE, `${token}\n`, { mode: 0o600 });
  console.log(`Saved to ${TOKEN_FILE}, readable by you alone. Restart the hub to use it.`);
  process.exit(0);
} else if (command === "test") {
  const pusher = loadPusher(pushBlock());
  if (!pusher) {
    console.error('Push messages are off: there is no "push" block in agentville.local.json, or it has a problem (see above).');
    process.exit(1);
  }
  const result = await pusher.notify("test", { title: "Agentville test", body: "Push messages work", villager: "Agentville", environment: "test" }, Date.now(), true);
  console.log(result === "sent" ? `Sent (${pusher.describe()}).` : "Not sent; see the line above.");
  process.exit(result === "sent" ? 0 : 1);
} else {
  console.error("Usage: npm run push -- token | test");
  process.exit(2);
}
