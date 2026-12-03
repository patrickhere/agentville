# Security

Agentville runs on your machine, reads what your Claude Code sessions are
doing, and can optionally run agents with access to your mail, chat and other
connected services. This page says what protects you, what does not, and how
to report a problem.

## Reporting a vulnerability

Please do not open a public issue.

Use **GitHub's private vulnerability reporting** on this repository (Security
tab, "Report a vulnerability"). Include what you found, how to reproduce it,
and what an attacker would gain. The maintainers will reply as soon as they can.

Of particular interest:

- any way for a permanent resident to send, post, create or change something
  outside the village without the user pressing a button in the page;
- any way for text a resident reads (mail, chat, a web page, another agent's
  message) to make it act, or to persist something, without the user's
  approval;
- any way for a web page other than the village to make the hub act;
- any way for one environment to read or change another's data.

## What Agentville assumes

- **The hub is reachable only from your own machine, and you are its only
  user.** It listens on `127.0.0.1` and has no login. Do not put it behind a
  reverse proxy, forward its port publicly, or bind it to a network interface.
  Anyone who can load the page can watch your sessions' activity, and that
  includes another account logged in to the same computer: do not run it on a
  shared machine. Answering and approving need the pairing key (below).
- **Your user account is trusted.** Another program running as you can already
  read your Claude Code files and could imitate the page. Agentville does not
  defend against that.
- **Claude Code's hooks are honoured.** The gates below are Claude Code
  pre-tool hooks. They rely on Claude Code running them and acting on the
  answer.

## What protects you

**The page.** Requests that answer, change or approve anything are accepted
only with the village's own origin and the pairing key. The key is kept in
`data/page-key`, readable only by you, and reaches a browser once, after the
`#` of the link `npm run pair` opens, which browsers do not send to servers.
So another website open in your browser cannot make these requests, and requests a browser marks as coming from another site are refused
outright, reads included. The page server hands out only the page's own
source, never other files in the project folder. The residents' own tool
endpoints are served at an address containing a secret that changes each time
the hub starts, and refuse browsers altogether.

**Push messages are off, and say little.** Nothing is sent anywhere unless
`agentville.local.json` has a `push` block. A message holds a villager's name,
"needs you", a tool's name and the environment's name: no prompts, commands,
paths or file contents unless you set `"detail": true`. The address must be
https (http only to this machine) and may not carry a password; a redirect is
refused, so a token never follows one to another host. The token is kept in
`data/push-token`, which the hub refuses to use if others can read it, and is
never printed; failures are logged by host and status only. At most one
message per villager every ten minutes (by default) and 30 an hour.

**Approvals name what they approve.** Keeping the Mayor's notes or confirming
your Slack account sends back what the page showed you, and is refused if that
has changed in the meantime. Drafts have identifiers that cannot be guessed
and are never reused.

**Answering a session from the village.** A permission prompt or a
multiple-choice question is shown with the command, file contents or choices
in full. The only lasting choices offered are the ones Claude Code itself
suggested, and of those only rules that allow a named tool and the switch to
accepting edits for the session. An answer goes back through the hook that
asked, so it can only settle that one request. No resident can answer: the
Mayor and the Messenger have no access to this.

**The Mayor** has no tools that write files, run commands or reach outside. His
outside reading is done by a separate clerk session whose only built-in tool is
tool search. Every call the clerk makes is put to the hub first, which allows a
connector tool only if its name reads as a lookup, or you allowed it by name,
and never if you blocked it or switched its connector off. A tool let through
on its name is refused if it is handed a web address or this machine's own
address, since "read what is at this address" can carry what was just read to
someone else's server. If the hub cannot be reached, the call is refused, and
the gate never goes through a proxy.

**After reading outside sources or the web**, the Mayor's conversation is
treated as holding other people's text for the rest of the day: he can no
longer write to villagers or remove a task, and notes or scheduled tasks he
tries to save or change wait for you to keep them. What is held, and what his
task runs brought back, is stored in a folder he cannot read, so it cannot
reach a later conversation behind your back. A briefing he writes in that
state is shown to you but not fed back to him.

**Scheduled tasks** run as separate sessions that may read the village and,
where you allowed it, your connectors. Their gate allows nothing that sends,
drafts or changes anything, including the Mayor's own tools for doing so.

**Messages to other agents.** The Mayor can only draft. A draft is sent, as
your message, when you press Send on it.

**Managing a villager** is the one exception, and it is off unless you switch
it on. Accepting the Mayor's offer for a villager (only the paired page can)
is a standing approval for that session: each time it stops between steps, the
hub sends it a message telling it to continue, as your message, without asking
you again. The limits:

- What is sent is fixed wording in `hub/manager.ts`. No model writes it. It
  tells the villager that it is automatic and is not approval for committing,
  pushing, deploying, deleting, sending or anything else it would normally ask
  about.
- A small model with no tools reads the villager's last message and chooses
  one of five words (between steps, a question, done, stuck, unclear) and
  whether the next step is risky. Only "between steps, not risky" sends the
  message. Anything unreadable counts as unclear and risky.
- That judgement can be wrong, and a villager's last message can be shaped by
  what it read. The worst outcome is one "continue" too many, to a session
  that still has its own permission prompts: the Mayor cannot answer those.
  The villager's own permission mode is what bounds it; a session you run
  with prompts switched off has no such bound.
- A session only acts on the message if your own `CLAUDE.md` says the Mayor's
  word on this is yours. `npm run manage -- on` writes that paragraph, and it
  is the one thing Agentville ever writes to a `CLAUDE.md`: it runs only when
  you run it, changes nothing else in the file, and `off` removes it. The
  hub never writes it. That paragraph is a standing
  instruction to every session that reads it, so anything able to deliver
  hook mail as Agentville on your machine could use it to say "continue".
  A villager that does not act is told once, not repeatedly.
- At most 25 messages per engagement, then it stops and tells you. Managing
  ends when the work is judged done, when you press Stop, when the session
  ends, and when the hub restarts.
- The villager's last message and your last prompt to it are sent to the model
  provider to be judged, wherever managing is switched on, for every villager
  whose turn ends (this is how he knows when to offer).

**The Tinkerer** reads more than the other residents and can do less. He may
read, and only read, the village record, Agentville's own folder, and the
folder of a session that has an unresolved issue (at most eight at a time;
the folder stops being his when the issue is resolved or removed). Inside
those folders, files that usually hold secrets are denied to him by Claude
Code's own permission rules: `.env` files, keys and certificates, credentials
files, `.ssh`, `.aws`, `.npmrc`, this folder's pairing key and local config.
That list is a list of names, not a guarantee: a secret kept in an ordinary
source file is readable to him. He has no connectors, cannot fetch a web page
of his choosing, cannot edit or run anything, and cannot answer a permission
prompt. He can search the web, so the words of a search reach the search
provider; he is told not to put your code in one. Once he has searched, what
he writes in an issue, and any draft, is marked as written after reading the
web. A fix for a villager is a draft, sent as your message when you press
Send. An issue report from a villager is given to him as information, not
instruction, and he looks into at most six an hour unprompted.

**The Messenger** can send without asking only to you, on Slack, to the one
account you confirmed is yours. He can only propose the account Slack itself
reports the connector is signed in as, and such a message may carry nothing
but the recipient and the words. For anyone else he can only look the
recipient up and draft. The hub accepts a draft only for an ID that came back
from that lookup. When you press Send, a delivery runs whose gate allows
exactly the calls for that connection, through the connector the recipient was
found on, to exactly that recipient, with exactly the words you approved,
once.

**Environments** keep their records, settings, notes and tasks inside their own
Claude Code config directory, and each resident runs under that environment's
login only.

## What does not protect you

- **The read-only rule is a rule about names.** A connector tool is judged by
  what it is called. A tool that changes something but is named like a lookup
  would be allowed. Settings lists every tool with the verdict so you can check
  and block. A tool you allow by name is not subject to the web-address check.
- **Your own sessions are trusted as peers.** What the Mayor reads about your
  villagers (their tasks, their latest words, the village record) is not
  treated as outside text. A session of yours that has itself been misled
  could mislead him. He still cannot act outside the village, and messages he
  drafts for other agents still wait for you.
- **The Mayor can still search the web after reading outside sources.** He
  loses the tool that fetches a page of his choosing, but a search query is
  itself sent to the search provider.
- **Other programs running as you** can post made-up hook events to the hub,
  and so make up villagers and questions, and can read the pairing key. See
  "What Agentville assumes".
- **Allowing from the village is as real as allowing in the terminal.** The
  command shown is cut off after 4,000 characters, and says so; read the rest
  in the terminal before allowing something that long.
- **The hub sees what connectors answer the Mayor.** To tell a failed lookup
  from an empty one, each answer passes through the hub, which keeps only how
  the call ended and, for a failure or a short answer that reads like one, up
  to 200 characters of it. That text is the connector's and is given to the
  Mayor as information, like the rest of a lookup.
- **A model reads your data.** The Mayor's clerk, his tasks, the Messenger and
  the Tinkerer send what they read to the model provider, as any Claude Code
  session does. For the Tinkerer that includes files from a project folder
  with an open issue.
- **Prompt injection is reduced, not removed.** A message written to mislead
  an agent can still shape what a resident tells you or drafts. That is why
  nothing leaves without your approval, and why you should read a draft before
  sending it, including who it is addressed to.
- **What you approve is on you.** A sent message goes out as you.
- **The hub keeps the village on disk** so a restart does not forget it:
  `data/village.json`, readable only by you, holds each villager's folder,
  state, what it left running, and the start of what it was last asked. An
  environment with its record switched off has those words left out.
- **A push service sees the names.** With push messages on, the service you
  chose (and anyone who knows a public ntfy topic) learns your villagers'
  names, the tools they ask for, your environments' names and when you are
  needed. Use a hard-to-guess topic, or your own server with a token.
- **The optional debug log** (`AGENTVILLE_LOG_EVENTS=1`) writes your prompts
  and tool input to `data/events.jsonl` in plain text.

## Supported versions

Only the latest commit on the main branch is supported.
