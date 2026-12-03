# Agentville

A live fantasy village of your Claude Code agents.

Every Claude Code session on your machine appears as a villager in a top-down,
16-bit-style village. Subagents follow their heroes around. Villagers walk to
the building that matches what they are doing, show what they are working on,
and wave for you when they need an answer. You can click one to read its latest
reply and type back to it.

![The village in demo mode](docs/village.png)

Agentville runs entirely on your own machine. There is no account, no server
and no telemetry.

> **Status: early.** It works and is used daily by its author on macOS. Linux
> support is newer. The interfaces will change, and parts of it (noted below)
> have not been tested outside one setup.

Agentville is an independent project. It is not affiliated with or endorsed by
Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic.

## What you get

- **A villager per agent.** Main sessions are heroes; subagents, explorers,
  planners and workflow agents each draw from their own pool of characters.
- **Work you can see.** Reading sends a villager to the library, editing to
  the forge, running commands to the workshop, searching the web to the tower,
  and so on. A speech
  bubble says what it is doing.
- **Who needs you.** A villager waiting on a permission or an answer is marked,
  counted in the header, and announced with a notification. Let the page
  show them ("Notices" in the header) and clicking one opens the village at
  that villager.
- **Who is waiting on something else.** A session that ended its turn with
  work still running behind it (a background command such as a CI watch, a
  monitor, a helper sent off by itself, a wake-up it set) is not resting, and
  is not shown that way. Its villager keeps watch where that kind of work is
  done, under an hourglass; the party list says "Waiting", and its status window
  says on what.
  The Mayor is told the same.
- **Answer them.** When a session asks for permission to use a tool, or asks
  a multiple-choice question, the same question appears in the village. Allow
  it, refuse it with a reason, or pick your answers there. The terminal's own
  prompt stays up, and whichever you answer first counts. Plans are left to
  the terminal.
- **Talk to them.** Select a villager to read its last reply, with Markdown
  rendered, and send it a message from the page.
- **Several environments.** If you keep more than one Claude Code config
  directory, each gets its own village, chosen in the header.
- **Sound, if you add it.** The village has a soundscape (ambience per
  building, cues for arrivals and messages, music), but no audio files are in the repository.
  [ASSETS.md](ASSETS.md#sound) explains why, and how to generate the sounds or
  use your own.

### The permanent residents (optional, off by default)

Two residents are not sessions of yours. Each is switched on per environment in
Settings, and each runs as headless Claude Code sessions under your own login.

- **The Mayor** watches the village, keeps a short briefing, and answers
  questions about what your agents are doing. He can read your connected
  outside sources (mail, chat, calendar and the like) if you allow it, and only
  ever read them. He can also run **tasks on a schedule** that you describe in
  plain words: "check my mail every minute and tell me about anything from a
  customer", "at 3, tell me whether Bram has finished".
- **The Messenger** carries messages out of the village, through connections
  you switch on. A message to anyone but yourself is drafted, shown to you with
  the recipient he found, and sent only when you press Send, exactly as
  approved.
- **The Tinkerer** is the village's issue desk. Tell him what is broken, or
  let a stuck villager report it to him; he reads what happened, finds the
  cause and writes down a suggested fix. He also checks the village's own
  workings (hooks, connectors that have stopped working, the sign-in) and
  takes over when a villager keeps failing, or when one the Mayor is managing
  gets stuck. He never changes anything: a fix
  for a villager is a draft you send.

The Mayor can also act as **project manager**, if you switch that on. When a
villager is working through a feature in steps and keeps stopping to ask
"shall I continue?", he offers to manage it. Say yes for that villager and he
tells it to continue each time, until the work is done. Real questions, steps
that reach outside or cannot be undone, problems, and "finished, what next?"
still come to you. Sessions take his word only after you run
`npm run manage -- on`, which adds a short paragraph saying so to your
`CLAUDE.md` ([INSTALL.md](INSTALL.md#letting-the-mayor-manage) explains why).

Nothing a resident does reaches another person or another agent without your
approval in the page. Managing is the one standing approval: you give it per
villager, for one piece of work, and what is sent is fixed wording. [SECURITY.md](SECURITY.md) describes how that is enforced
and where its limits are.

## Quick start

You need macOS or Linux, Node.js 22 or later, and Claude Code installed and
signed in.
Agentville was built against Claude Code 2.1; see the note on versions in
[INSTALL.md](INSTALL.md#requirements).

```sh
git clone https://github.com/Ayodehi/agentville.git
cd agentville
npm install
npm run hooks -- install --scope user
npm start
```

Then open <http://127.0.0.1:4747> and start (or restart) a Claude Code session.
Its villager arrives within a moment.

To look around without any sessions, open <http://127.0.0.1:4747/?demo=12&busy>.

[INSTALL.md](INSTALL.md) has the full steps, the configuration file, how to
remove the hooks again, and troubleshooting.

## How it works

```
Claude Code sessions --hooks--> Hub --WebSocket--> Village page (browser)
```

- **Hooks.** Claude Code runs a small shell script on each event (a prompt, a
  tool call, a subagent starting). The script posts the event to the hub and
  exits. If the hub is not running, it does nothing and your session is
  unaffected.
- **Hub.** One Node.js process (`hub/`) listening on `127.0.0.1:4747`. It keeps
  track of who is in the village, reads session details from Claude Code's own
  files, serves the page, and runs the permanent residents.
- **Page.** A [Phaser](https://phaser.io) scene with ordinary HTML windows over
  it (`web/`).

[ROADMAP.md](ROADMAP.md) lists what is planned. [docs/HISTORY.md](docs/HISTORY.md)
records how it was built and where each piece lives in the code.

## Keys

| Key | Does |
|---|---|
| Click | Select a resident |
| Tab | Next resident |
| Esc | Close windows |
| P | Party list |
| M | Sound mixer |
| L | Name labels |
| H | Help |
| Drag, scroll, 0 | Pan, zoom, reset the view |

## Development

```sh
npm run typecheck   # TypeScript, no output
npm test            # unit tests (Node's test runner)
npm run dev         # hub with restart on change
npm run shot -- out.png   # screenshot the village in headless Chrome
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

The source code is under the [MIT License](LICENSE).

The art is **not** MIT. It is AI-generated, included so the village runs, and
may be used as part of Agentville or a fork, but not reused separately. No
sound files are included. See [ASSETS.md](ASSETS.md).
