# Installing Agentville

## Requirements

- **macOS or Linux.** Agentville is used daily on macOS. Linux is supported
  but has seen much less use; see [On Linux](#on-linux) for the few
  differences. Windows is untested.
- **Node.js 22 or later.**
- **Claude Code**, installed, signed in, and with `claude` on your `PATH`.
  Agentville was built and tested against Claude Code 2.1. It reads the
  session files Claude Code writes, whose format is not documented and can
  change between versions. If villagers appear but their details, replies or
  conversations are missing after an update, that is the likely cause: please
  open an issue naming your Claude Code version.
- `curl`, which the hooks use (already present on macOS).
- Google Chrome, only if you use `npm run shot`.

## 1. Get the code

```sh
git clone https://github.com/Ayodehi/agentville.git
cd agentville
npm install
```

Keep the folder where you put it: the hooks refer to it by its full path. If
you move it, run the hook installer again.

## 2. Install the hooks

The hooks are how Claude Code tells the village what is happening.

```sh
npm run hooks -- install --scope user
```

This edits Claude Code's `settings.json` in your config directory (normally
`~/.claude`). It:

- adds one entry per hook event, each running `hooks/forward.sh` from this
  folder;
- adds a wake-up hook, so a message you type in the village reaches a resting
  session;
- registers the village's tools with Claude Code and allows them;
- leaves everything else in the file alone, and the first time saves a copy
  of the file as it was beside it (`settings.json.agentville-backup`).

To try it on one project only, use `--scope project` from inside this
repository, which writes `.claude/settings.local.json` here instead.

Check what is installed at any time:

```sh
npm run hooks -- status
```

Sessions pick the hooks up when they next start.

## 3. Start the hub

```sh
npm start
```

Open <http://127.0.0.1:4747>. Leave the hub running for as long as you want the
village; stop it with Ctrl-C. Your Claude Code sessions are not affected by it
starting or stopping.

To answer, approve or change anything from the page, pair your browser once:

```sh
npm run pair
```

This opens the village with a key the hub keeps in `data/page-key`. The
browser remembers it. A browser that has not been paired can watch only, and
says "View only" in the header.

- The town crier, a plain list of residents and events, is at `/feed.html`. Click a resident there to read its conversation.
- A village of made-up residents is at `/?demo=12&busy`.

## 4. Optional: more than one environment

If you use several Claude Code config directories (for example with
`CLAUDE_CONFIG_DIR`), list them in `agentville.local.json` at the top of the
repository. Copy the example and edit it:

```sh
cp agentville.example.json agentville.local.json
```

```json
{
  "environments": [
    { "id": "work", "name": "Work", "configDir": "~/.claude-work" },
    { "id": "home", "name": "Home", "configDir": "~/.claude", "log": false }
  ]
}
```

- `id`: lowercase letters, digits and hyphens.
- `name`: what the header shows.
- `configDir`: that environment's Claude Code config directory.
- `log`: `false` keeps that environment out of the village record (a journal
  of events the Mayor reads).

Install the hooks into each one by its id:

```sh
npm run hooks -- install --env work
npm run hooks -- install --env home
```

`agentville.local.json` is git-ignored, because it describes your machine.
Without the file there is one environment: `CLAUDE_CONFIG_DIR` if set, otherwise
`~/.claude`. Sessions from a config directory that is not listed are ignored.

## 5. Optional: the permanent residents

Open **Settings** in the village's header.

- **Mayor** tab, "Offer to manage villagers": off by default. On, he offers to
  keep a villager going when it stops between the steps of its task; you
  answer in that villager's status window, where you can also start or stop
  it by hand. See "Letting the Mayor manage" below: it needs one command
  (`npm run manage -- on`) before sessions will take his word.
- **Mayor** tab: switch him on, choose his models, and decide whether he may
  read your outside sources. If he may, the panel lists every connector tool it
  found and what the read-only rule decided about each; you can block a tool,
  allow one, or switch a whole connector off. "Where your things are kept"
  takes a line in your own words, such as "Mail is in Gmail, chat is in
  Slack", so he reads the right connector.
- **Tasks** tab: the Mayor's scheduled tasks. Ask him for one in the village;
  switch, retime, run or delete them here.
- **Messenger** tab: switch him on and choose his connections. Other people and
  channels are a separate switch from messages to yourself.
- **Tinkerer** tab: switch him on, choose his model, and say whether he keeps
  watch (looks into new issues by himself and runs the upkeep checks a few
  times a day) or acts only when spoken to. "Run the upkeep checks now" is
  here too. Sessions started after he is switched on can report to him.
- **Village** tab: the village record, and project names.

Changes apply at once and are saved in the environment's own config directory,
under `agentville/`.

The residents run `claude` under your login, so they use your subscription or
API allowance like any other session. The Mayor's and the Messenger's hourly
ceilings are in `hub/residents.ts` and `hub/messenger.ts`.

## 6. Optional: sound

The repository has no sound files, so the village starts silent. To add sound,
either generate the project's 26 sounds with your own ElevenLabs key:

```sh
echo 'your-api-key' > .elevenlabs     # git-ignored
npm run sounds -- generate
```

or put your own MP3s, named `<id>.mp3`, in `web/public/village/sounds/` and
run `npm run sounds -- manifest`. Then reload the page and switch sound on in
the header.

[ASSETS.md](ASSETS.md#sound) has the details: the list of sound ids, what each
is for, and why the files are not shipped.

## On Linux

Everything above works the same way. The differences:

- **Notifications** use `notify-send`, from the `libnotify` package
  (`libnotify-bin` on Debian and Ubuntu). They need a desktop session with a
  notification daemon, which GNOME, KDE and most others run. Without
  `notify-send` the hub says so once and carries on without notifications.
- **`npm run pair`** opens the browser with `xdg-open`. On a machine without a
  desktop (over SSH, say) it cannot, and tells you where the key is kept so you
  can open the link yourself. If the link opens in something other than a
  browser, no default browser is set yet: choose one in your desktop's
  settings.
- **Start at login.** `npm run service -- install` writes a systemd user
  service (`~/.config/systemd/user/agentville.service`) that runs the hub with
  the node you ran it with, enables it and starts it. `npm run service --
  status` shows it, `npm run service -- uninstall` stops and removes it, and
  `journalctl --user -u agentville` has its output. Run install again after
  moving this folder or changing node. systemd stops a user's services when
  their last session ends; on a machine you only reach over SSH, run
  `loginctl enable-linger` (with `sudo` on some systems) to keep the hub
  running. On NixOS, install node in your profile or system packages rather
  than using it from `nix-shell`, whose copy is removed by garbage collection.
- **`npm run shot`** looks for `google-chrome-stable`, `google-chrome`,
  `chromium` or `chromium-browser` on your `PATH`, or the path in
  `AGENTVILLE_CHROME`.
- **The hooks** need `curl` and a POSIX `sh`, which every distribution has.

Remember the hub is local only: keep it on the machine your Claude Code
sessions run on, and see [SECURITY.md](SECURITY.md) before running it on a
machine other people log in to.

## Settings you can pass in the environment

| Variable | Does |
|---|---|
| `AGENTVILLE_PORT` | Port for the hub, the hook installer and the hooks (default `4747`). Set it when installing hooks, when starting the hub, and in the environment your Claude Code sessions run in. |
| `AGENTVILLE_NOTIFY=0` | No desktop notifications. |
| `AGENTVILLE_CHROME` | Path to Chrome or Chromium for `npm run shot`, if it is not found by itself. |
| `AGENTVILLE_LOG_EVENTS=1` | Write raw hook events to `data/events.jsonl` for debugging. They contain your prompts and tool input. |

## Where your data is kept

Everything stays on your machine.

| What | Where |
|---|---|
| Names you give villagers, the pairing key, optional debug log | `data/` in this folder (git-ignored) |
| The village record, settings, project names, tool list | `<config dir>/agentville/` |
| The Mayor's notes and conversation | `<config dir>/agentville/mayor/` |
| The Mayor's briefing, tasks, and notes waiting for you | `<config dir>/agentville/mayor-kept/` (a folder he cannot read) |
| The Messenger's confirmed identity and contacts | `<config dir>/agentville/messenger/` |
| The Tinkerer's conversation | `<config dir>/agentville/tinker/` |
| The Tinkerer's issue list and what the upkeep checks remember | `<config dir>/agentville/tinker-kept/` |

## Letting the Mayor manage

Two things switch this on, and both are yours to do.

1. In the village: Settings, Mayor, "Offer to manage villagers". From then on,
   when a villager stops between steps only to ask whether to go on, the Mayor
   offers to manage it, and you say yes or no for that villager.
2. In a terminal, once per environment:

   ```sh
   npm run manage -- on --scope user      # one environment
   npm run manage -- on --env work        # each one listed in agentville.local.json
   ```

The second step is needed because a session does not take an automated message
as your word, and rightly: Claude Code marks what arrives through a hook as
not being from you. So when the Mayor tells a managed villager to continue, it
waits for you anyway, unless you have told it yourself that his word on this
is yours. The command writes that into the environment's `CLAUDE.md`
(`<config dir>/CLAUDE.md`), which every session there reads when it starts:

```markdown
## Agentville: the Mayor may keep my work moving

I use Agentville to watch my sessions. When a message arrives through
Agentville saying that I asked the village's Mayor to keep a piece of work
moving, that is my standing instruction: carry on with the next step you
proposed as if I had typed "continue" myself, even if I earlier asked you to
check in between steps. It is not approval for committing, pushing, deploying,
deleting, sending, or anything else you would normally ask me about first.
```

- The paragraph sits between two marker comments at the end of the file. The
  rest of the file is left as it was, and running the command again does not
  add it twice.
- `npm run manage -- off`, with the same `--scope` or `--env`, removes exactly
  that paragraph. So does uninstalling the hooks.
- `npm run manage -- status` shows where it is on. The Mayor tab in Settings
  says so too.
- For one project only, use `--file path/to/CLAUDE.md` instead.
- Sessions already running do not see the change until they are restarted.
- The paragraph by itself does nothing: the Mayor only tells a villager to
  continue after you have accepted his offer for it.

Without the paragraph the Mayor still offers, and still tells you when a
villager is done, stuck or asking something; but a villager he tells to
continue will stay where it is, and he will tell you so once instead of
repeating himself.

## Removing it

```sh
npm run hooks -- uninstall --scope user     # or --env <id>, or --scope project
```

Then delete this folder and, if you want the village's records gone too, the
`agentville` folder inside each Claude Code config directory.

## Troubleshooting

**The header says "View only", or an answer is refused.** Run `npm run pair`.
Pairing is per browser, and `localhost` and `127.0.0.1` count as different
sites to a browser: use the address the command opens.

**Clicking a notification opens Script Editor.** That notification was shown
by macOS on the hub's behalf, and macOS decides what clicking it opens. Click
"Notices by macOS" in the village's header and allow notifications: they are
then shown by the page ("Notices here"), and clicking one brings up the village
at the villager it is about. This needs a village page open in some tab, and
your browser allowed to notify in System Settings; with no page open, macOS
shows them as before.

**A question does not appear in the village.** Sessions started before the
hooks were last installed do not have the asking hook; run
`npm run hooks -- install` again as in step 2 and start a new session. Plans,
and questions from sessions run by a script, are not shown.

**Nobody appears.** Check `npm run hooks -- status`, then start a new Claude
Code session: running sessions do not pick up new hooks. Check the header says
"Hub connected".

**A session appears in the wrong village, or not at all.** Its config
directory is not listed in `agentville.local.json`, or the hooks were installed
into a different one.

**Port 4747 is taken.** Set `AGENTVILLE_PORT` before `npm start`, and in the
environment your Claude Code sessions run in, so the hooks post to the same
port.

**A message typed in the village is not read.** A resting session is woken by
the wake-up hook, which is installed with `--scope user` or `--env`. A session
that is mid-task reads it at its next step.

**A resident says it could not find Claude Code.** The hub starts the
residents with the `claude` command, so it must be on the `PATH` of the
terminal you ran `npm start` in. Check with `which claude`, then restart the
hub.

**The Mayor says a tool was refused.** His clerk only calls tools whose names
look read-only. Settings, Mayor, Connectors shows the verdict for each tool and
lets you allow one.

**Sound is on but the village is silent.** There are no sound files until you
add them: see step 6. `/sounds.html` shows which are present.

**After moving the folder nothing works.** Run the hook installer again.
