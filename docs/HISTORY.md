# Agentville - build history

How the project was built, phase by phase, kept as a record. It names the file
each piece lives in, which makes it a useful map of the code. For what is
planned next, see [ROADMAP.md](../ROADMAP.md).

A live, top-down 16-bit fantasy village running locally on this Mac, where every
Claude Code agent (main sessions, subagents, workflow agents) appears as a
resident and visibly does its work.

Each phase ends with something you can see in the browser. The proof of concept
is complete at the end of Phase 4.

## Architecture (fixed across all phases)

```
Claude Code sessions --hooks--> Hub --WebSocket--> Village page (browser)
```

- **Hub:** one local Node/TypeScript process. Receives hook events, tracks live agents.
- **Hooks:** async command hooks run `hooks/forward.sh`, which posts each event to the hub. Manage with `npm run hooks -- install|uninstall --scope user|project` and `npm run hooks -- status`.
- **Environments:** the hub can watch several Claude Code config directories, listed in `agentville.local.json` (not committed; format in `hub/environments.ts`). The village shows one at a time, chosen in the header. Install hooks into one with `npm run hooks -- install --env <id>`. Unlisted config directories are ignored.
- **Pages:** `/` is the village, `/feed.html` is the live feed. `npm run shot -- out.png` screenshots the village in headless Chrome.
- **Village page:** Phaser 2D page served by the hub.
- **Art:** AI-generated, held consistent by one style-guide paragraph and one character-sheet template.

## Decisions needed before starting

- [x] Approve installing hooks in user settings (`<config dir>/settings.json`), which affects every session under this config
- [ ] Choose the image generator: Higgsfield, or ElevenLabs on a Pro plan (its image API rejected the current key)

## Phase 0 - Foundations

**You will see:** an empty page served from the hub saying "Agentville is running".

- [x] `git init`, with `.elevenlabs` ignored
- [x] Project skeleton: hub, web page, shared event types
- [x] One command to start everything

## Phase 1 - Live event feed

**You will see:** a plain page listing every live agent and its actions, updating in real time.

- [x] Hub endpoint that receives hook events
- [x] Install hooks: session start/end, subagent start/stop, tool start/finish, stop, notification, prompt submit
- [x] Confirm sessions are unaffected when the hub is not running
- [x] Seed already-running sessions from the session registry on hub start
- [x] Link each subagent to its parent
- [x] Test: does a Workflow run show up? Yes: workflow agents fire the same hooks as subagents, and appear under the session that ran the workflow
- [x] Live feed page: agents, parent/child, current action

## Phase 2 - The village

**You will see:** the finished village map in the browser, with smoke, water and flags moving.

- [x] Write the style-guide paragraph (high-fantasy medieval, 16-bit top-down) - see `art/STYLE.md`
- [x] Check whether ElevenLabs can generate images with the existing key - no: its image API needs a Pro plan (the key got `paid_plan_required`)
- [x] Choose an image generator - Higgsfield (CLI plus project skills in `.claude/skills/`), model GPT Image 2.6
- [x] Generate low-resolution map drafts, pick one, render the final - `web/public/village/map.png`, prompts in `art/map-prompt.txt` and `art/map-final-prompt.txt`
- [x] Buildings on the map: library, forge, alchemist's workshop, scrying tower, guild hall, tavern
- [x] Walkable-area grid and door positions for each building (press `G` in the village to see them)
- [x] Ambient animation: chimney smoke, wellspring glow, birds (building names show on hover, or all with `L`)
- [x] Camera pan and zoom

## Phase 3 - Residents

**You will see:** one character per live agent standing in the village, each visibly different, appearing and leaving as agents start and stop.

- [x] Character-sheet template: 12 poses (3 walk frames x 4 directions), fixed size - `art/character-sheet-prompt.txt`, sliced to 96 x 128 cells
- [x] Generate a roster of 24 fantasy characters on that template - `art/roster.json`, `npm run characters -- generate` (four jobs at a time, the plan's limit)
- [x] Slice sheets into animation frames - `npm run characters -- slice`; review sheet at `art/characters/contact.png`
- [x] Assign a character to each agent by hashing its ID (same agent, same look; steps to a free character if taken)
- [x] Distinguish main agents from subagents: heroes are taller with a name banner; helpers are grouped by agent type (scouts, scholars, journeymen, constructs) and show their name on hover
- [x] Spawn and despawn tied to the live event feed
- [x] Walk animation in four directions, ready for Phase 4 - try `/?demo=4&walk`; `/?demo=24` shows the whole roster

## Phase 4 - Behaviour (proof of concept complete)

**You will see:** agents walking to the building that matches their work, with speech bubbles, and subagents trailing their parent.

- [x] Pathfinding on the walk mask - `web/src/village/pathfind.ts`
- [x] Map tools to buildings (read/search -> library, edit/write -> forge, shell -> workshop, web and MCP tools -> tower, spawn -> guild hall, idle -> tavern) - `web/src/village/destinations.ts`; a character only sets off once a place has been wanted for a moment (`behaviour.ts`)
- [x] Speech bubble showing the current action (main agents while a tool runs; helpers on hover)
- [x] Emotes: thinking, waiting on permission, finished, error
- [x] Subagents spawn beside their parent, go to their own work, trail the parent when they have none, and walk back to report when finished
- [x] New sessions walk in through the west arch
- [x] End-to-end test with several sessions, subagents and a workflow running at once - sessions and subagents watched live; workflow agents confirmed present as constructs, their walking not watched
- Try it without live work: `/?demo=10&busy`

## Phase 5 - Interaction

**You will see:** click any resident to open an RPG-style status window and dialogue box.

- [x] Status window: task, current action, recent actions, model, tokens - click a resident; details come from `GET /agents/<id>/details`, read from the agent's transcript on request
- [x] Dialogue box with the agent's latest message, typed out
- [x] Party list to jump to a session (`Tab` steps through, `Esc` closes); the camera follows the selected resident
- [x] Highlight agents that are blocked waiting on you: red ring, pulsing party entry, header count and browser tab title

## Phase 6 - Sound (ElevenLabs)

**You will hear:** village ambience, action sounds, and optionally spoken agent lines.

- [x] Ambient loop and background music - two original themes that alternate; birdsong everywhere
- [x] Sound effects per building (louder as the camera nears) and for arrive, summon, report back, finish, error, needs-attention (a bell, repeated until answered)
- [ ] Optional: a distinct voice per character reading its speech bubble - deferred: it would send session text to ElevenLabs. Each character has a pitched "talk blip" instead
- [x] Volume and mute controls - "Sound" in the header, `M` toggles; sound stays off until switched on
- [x] Load the key at runtime from `.elevenlabs`; never commit or log it - only `scripts/sounds.ts` reads it (`npm run sounds -- generate [id] [--force]`); the browser plays saved files. Audition them at `/sounds.html`; list in `art/sounds.json`

## Phase 7 - Communication through the village

**You will see:** agents delivering messages to each other, and your typed messages reaching an agent.

- [x] MCP server on the hub with village tools - `village_say`, `village_status`, `village_residents`, `village_send`, at `/mcp/<environment id>`; the hub learns who called from the hook event for the same call
- [x] How agents use them - guidance travels in the MCP server's own instructions, so no `CLAUDE.md` is edited
- [x] Mail delivered to busy agents at their next tool call - the hub's answer to the hook carries it
- [x] Waking idle agents - a background wake-up hook (`hooks/wait.sh`), for messages from you only and interactive sessions only. Channels were evaluated and not used: they need a launch flag on every session
- [x] Answering from the village - a blocking `PermissionRequest` hook (`hooks/ask.sh`) hands the request to the hub (`hub/asks.ts`) and waits; the page shows a card in the dialogue window and its answer goes back as the hook's output. Verified by experiment: the terminal's prompt stays up meanwhile, the first answer counts, a late hook answer is ignored, and a timed-out hook leaves the terminal's prompt standing. Plans (`ExitPlanMode`) are deliberately left to the terminal.
- [x] Pairing - a key in `data/page-key` (`hub/pageKey.ts`, `npm run pair`) that every request which answers, approves or changes something must carry (`web/src/key.ts`).
- [x] Prometheus metrics - `hub/metrics.ts`, served on its own port when `AGENTVILLE_METRICS_PORT` is set. Gauges from the live state, a counter of `PermissionRequest` hook events, and a histogram fed by the same wait tracking as the notifications (`WaitWatch`). Labels: environment id and state only.
- [x] Honest lookups - the clerk's and a task's `PostToolUse` and `PostToolUseFailure` hooks post to `/heard` and `/task-heard`; `callOutcome` and `describeCalls` (`hub/residents.ts`) turn them into a line per call for the Mayor. The user's note on where things are kept is `mayor.sources`.
- [x] Visualise messages as couriers - a wisp of light for your messages, agent mail, and Claude Code's built-in message tool (the last not yet seen live)
- [x] Type a message to an agent from the village - the box under a selected resident's dialogue
- Rules: mail goes to main sessions only and never crosses environments; mail between agents never wakes anyone and is labelled as from a peer; limits in `hub/mail.ts`
- Install per environment with `npm run hooks -- install --env <id>` (adds the wake-up hook, registers the tools, allows them without prompting)

## Phase 8 - Names, strolling and a bigger village

**You will see:** short names over villagers' heads, idle villagers wandering, and eleven buildings on a larger map, including ones for planning and PR reviews.

- [x] Short names: each main session gets a first name from `shared/names.ts`, shown as "Bram · project"; click the name in the status window to rename; kept in `data/names.json`; `village_send` accepts the short name
- [x] Idle strolling: rest at the tavern, walk to a spot (wellspring, arch, pier, pond jetty, garden benches, lanes), stand, stroll on or go home - `web/src/village/wander.ts`, spots in `villageData.ts`
- [x] The hub recognises kinds of work - `shared/activity.ts` (add a command there to teach it): plan mode and Plan helpers -> Council Chamber; review commands, review skills and `gh pr view/diff/checks` -> Assay House; tests, linters, type checks -> Proving Grounds; git, PRs, deploys -> Harbour; cloud, containers, databases -> Mine
- [x] Bigger map (2040 x 1360 world, eleven buildings), repainted from a new layout guide - drafts in `art/drafts/village2-*.png`
- [x] Place sounds for the five new buildings (council, assay, proving, harbour, mine) - prompts in `art/sounds.json`

## Phase 9 - Permanent residents: the Mayor

**You will see:** a Mayor standing by the wellspring who knows what every villager is doing, a desktop notification when a villager waits on you, and each villager's day in its status window.

- [x] The village record: a journal per environment at `<config dir>/agentville/journal/` (one file a day, 30 days kept), switched by the environment's `log` setting - `hub/journal.ts`; "Earlier today" in the status window
- [x] Desktop notification when a villager or its helper has waited on you for a few seconds - `hub/notify.ts` (set `AGENTVILLE_NOTIFY=0` to silence)
- [x] The Mayor, one per environment, off unless `"mayor": { "enabled": true }` is set for it in `agentville.local.json` - `hub/residents.ts`
  - runs as a headless, restricted Claude Code session only when something calls for it; no shell, no file writing, files confined to its own folder and the journal
  - a cheap model triages incidents (a wait over three minutes, three failures in five minutes, a note from a villager); the larger model looks into what triage hands over and answers you
  - its own tools (`hub/residentTools.ts`): `village_state`, `journal_read`, `villager_details`, `briefing_set`, `notify_user`, `notes_write`, `village_send`
  - one conversation a day plus `notes.md`, kept in `<config dir>/agentville/mayor/`
  - ceilings: 12 triage calls and 6 self-started wakes an hour
- [x] Outside sources, read-only, per environment with `"mayor": { "enabled": true, "connectors": true }`: the Mayor's `outside_lookup` sends a clerk (a separate, throwaway session) to read whatever connectors that environment has
  - the clerk's only built-in tool is tool search; a hook puts every tool call to the hub's gate, which passes reads of connectors (judged by name, `isReadTool`) and refuses the rest, including tools the environment pre-approves; it fails closed
  - what the clerk read never reaches the Mayor directly, only its report, marked as other people's text
  - once a day's conversation holds a report: no mail to villagers, new notes wait for your Keep or Discard, and with connectors on the Mayor cannot fetch arbitrary web pages
  - ceiling: 10 lookups an hour
- [x] Portal travel: magicians (Ember Mage, Star Reader) and the Mayor go to a work building by a portal of blue flame - `web/src/village/warp.ts`, `portal.ts`; sounds `warp`, `emerge`
- [x] Project names from three sources, kept per environment in `<config dir>/agentville/projects.json` - `hub/projects.ts`
  - the user's name (click the project in the status window; empty gives it back), else the Mayor's short name, else the folder's name
  - the Mayor is asked once per hub run about any folder name over 14 characters (a small call to the cheap model); it can also rename with `project_name_set`
- [x] Relays: asked to tell a villager something, the Mayor drafts it (`relay_propose`); it is sent, as the user's own message, only when the user presses Send in his status window - `hub/relays.ts`
- [x] The Messenger, the second permanent resident: carries messages out of the village - `hub/messenger.ts`
  - per environment: `"messenger": { "enabled": true, "connections": { "slack": { "enabled": true } } }`; enabled with no connections, he can send nothing
  - Slack connection: direct messages to the user themself only. He finds the user's Slack ID, the user confirms it once in his status window, and the hub then passes a send only to that ID (`messengerPermits`)
  - same boxing as the clerk: one built-in tool, every call put to the hub's gate, which fails closed; only the user speaks to him; 20 sends an hour
- [x] Settings panel, per environment, taking effect at once with no restart - `hub/settings.ts`, `hub/discovery.ts`, `web/src/village/settings.ts`
  - precedence: built-in defaults, then `agentville.local.json`, then `<config dir>/agentville/settings.json` (written only by the hub, holds only what differs)
  - residents read their settings each time they act; switching one on or off brings it into or out of the village
  - tool discovery: a session whose only tool is tool search lists every connector's tools; a hook hands the results to the hub (names only, kept in `tools.json`); its gate refuses everything else
  - the Mayor's connectors: each tool shows the read-only rule's verdict and can be left to the rule, always allowed or always blocked; a whole connector can be switched off; allowing a tool the rule distrusts is asked about first
  - also: models, how long a wait is long, the Messenger's connections and confirmed identity, the village record, project names
  - changes are accepted only from the village page (same check as relays)
- [x] The Messenger writes to other people and channels, each message sent by the user - `hub/outbox.ts`
  - he looks the recipient up (lookup tools only) and drafts with `message_propose`; the hub takes a draft only for an ID that came back from a lookup on that errand, or one written to before
  - the draft waits in his status window with the ID, the line of the lookup it was found on, and "new recipient" where it is one; the user rewords, sends or drops it
  - on Send, a delivery errand runs whose gate passes only the route's calls, to exactly that recipient with exactly those words, once; "sent" is recorded only when the service answers
  - connections are data (`CONNECTIONS`): Slack (people, channels) and Teams (a one-to-one chat opened then written in; channels by team and channel ID)
  - settings: `connections.slack.others`, `connections.teams.enabled`
- [x] The Mayor hands the Messenger an errand: `relay_propose` addressed to "the Messenger" drafts it, and it reaches him only when the user sends it from the Mayor's window (a message to anyone but the user then waits again in the Messenger's)
- [ ] The Messenger: receiving
- [x] Render Markdown in the dialogue box and the Mayor's briefing (headings, lists, code, quotes, tables, links); speech bubbles and the day's log show the words alone
- [ ] Villagers stay put when their work flits between buildings
- [ ] A secret held by the page for approvals; the Mayor reports which tools were called when a lookup comes back empty
- [x] The Mayor's tasks: things he does on a schedule - `hub/tasks.ts`, run from `hub/residents.ts`
  - schedules: every N minutes (1 minute to a week), daily at a time (optionally on some weekdays), or once (after a delay, or at a time); kept as `tasks.json` in `mayor-kept/`, a folder he cannot read
  - he sets them up from conversation with `task_set`, `task_list`, `task_cancel`; the user switches, retimes, runs and deletes them in Settings under Tasks
  - each run is its own short session on `taskModel`, apart from the conversation and one at a time: it may read the village and (where outside sources are on) the connectors, through its own gate, and nothing else
  - a run answers with a verdict (noteworthy or not, a headline, a summary, a memo for the next run); the hub keeps the result and notifies per the task's setting (when it matters, every run, never), at most 12 notices an hour
  - a task made or reworded after the Mayor read outside sources is held until the user keeps it; reading past results marks the conversation as holding outside material
  - settings: `mayor.tasksEnabled`, `mayor.taskModel`
- [x] The Tinkerer, the third permanent resident: the issue desk - `hub/tinker.ts`, `hub/issues.ts`, `hub/upkeep.ts`
  - per environment: `"tinker": { "enabled": true, "model": "...", "watch": true }`; his own tool server (`/tinker`), no connectors, no WebFetch, deny rules for secret-looking files
  - issues from the user, from villagers (`village_report_issue`) and from the hub (repeated failures, upkeep checks); kept in `tinker-kept/issues.json`
  - upkeep: hooks, connectors that stopped working (`claude mcp list`, change-based), sign-in ending (the warning Claude Code prints on a resident's run)
  - left out on purpose: a "newer release" check (the hub makes no outward calls)
- [x] The Mayor as project manager - `hub/manager.ts`: `mayor.manage`; each main session's turn end is judged by the triage model (`judgeStop`); offer, accept on the paired page (`/agents/<id>/manage`), fixed `NUDGE` posted as the user's mail; first standing approval in the village
- [x] The standing instruction - a session refuses hook-delivered mail as the user's word, so `npm run manage -- on` writes a marked paragraph to the environment's `CLAUDE.md` (`hub/standing.ts`, `scripts/manage.ts`); removed by `off` and by uninstalling the hooks; Settings shows whether it is there
- [x] Waiting on background work - `shared/background.ts`: `Agent.background` kept from PostToolUse (`backgroundTaskId`, a monitor's `taskId`, `async_launched`, a wake-up's `scheduledFor`) and cleared by the task notice (a prompt with `<status>`), a stop call, or a new process; the page derives "watching" (idle with live background work): place by the work's kind, hourglass, violet gem; residents see it in `village_state`; the manager's judge has a "waiting" kind that never nudges
- [x] The village survives a hub restart - `hub/stateFile.ts`: agents (not residents, no tools in flight), who is waiting and since when, kept in `data/village.json` and restored if under ten minutes old; `hooks/ask.sh` re-posts a question whose connection the hub dropped
- [x] Notifications from the page - the hub sends a `notice` to pages that registered as notifiers (`tell` in `hub/index.ts`); clicking one opens the village at the villager; macOS (`osascript`) only when no page will show it
- [ ] Tasks: active hours, drafting from what a run finds, delivery by the Messenger; more residents; acting outside the village

## Later

- [ ] Package hooks and MCP server as a single plugin
- [ ] Move to 3D (engine decision deferred; hub protocol stays the same)
