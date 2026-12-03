import * as Phaser from "phaser";
import type { Agent, AgentDetails, AskView, FeedItem, HistoryItem, HubMessage, Mail } from "../../shared/events.ts";
import { connectHub } from "./hub.ts";
import { hubFetch, isPaired, UNPAIRED } from "./key.ts";
import { ambientFocus, ambientOptions, isQuiet } from "./village/ambientMode.ts";
import { demoAgents, demoDetails, startBusyDemo } from "./village/demo.ts";
import { Panels } from "./village/panels.ts";
import { SettingsPanel } from "./village/settings.ts";
import { RESIDENTS_READY, VillageScene } from "./village/scene.ts";
import { cycle, keepIfPresent } from "./village/selection.ts";
import { Soundscape, type Channel } from "./village/soundscape.ts";
import { MAP_IMAGE } from "./village/villageData.ts";

const statusEl = document.getElementById("status")!;
const countsEl = document.getElementById("counts")!;
const waitingEl = document.getElementById("waiting")!;
document.getElementById("placeholder")!.hidden = MAP_IMAGE !== null;

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  backgroundColor: "#14121f",
  pixelArt: true,
  scale: { mode: Phaser.Scale.RESIZE, width: "100%", height: "100%" },
  scene: [VillageScene],
});

// For debugging and for scripts/shot.ts, which exports the map as a layout reference.
const sound = new Soundscape();
(window as unknown as { agentville: { game: Phaser.Game; sound: Soundscape } }).agentville = { game, sound };

/** Every agent the hub knows, in every environment. */
const everyone = new Map<string, Agent>();
/** The agents of the environment being shown: the ones in the village. */
const agents = new Map<string, Agent>();
let environments: Array<{ id: string; name: string; folder: string }> = [];
const ENVIRONMENT_STORE = "agentville.environment";
let environment: string | null = localStorage.getItem(ENVIRONMENT_STORE);
const environmentsEl = document.getElementById("environments")!;
const emptyEl = document.getElementById("empty")!;
const emptyCommandEl = document.getElementById("empty-command")!;
const emptyWhereEl = document.getElementById("empty-where")!;
const emptyFolderEl = document.getElementById("empty-folder")!;
let emptyHidden = false;
/** Nothing is known about who is here until the hub has said. */
let snapshotSeen = false;
const feed: FeedItem[] = [];
const mail: Mail[] = [];
const MAIL_SHOWN = 6;
const FEED_KEPT = 600;
const RECENT_SHOWN = 10;
const DETAILS_EVERY_MS = 3000;

// `/?demo=12` fills the village with made-up residents instead of live ones,
// for looking over the character roster.
const query = new URLSearchParams(location.search);
const demoCount = Number(query.get("demo") ?? 0);
const demo = demoCount > 0;
document.getElementById("demo-exit")!.hidden = !demo;

// `/?ambient`: for a screen nobody touches. Nothing to click; the camera goes to
// whoever needs you, else takes turns with the busy villagers.
const ambient = ambientOptions(query);
document.body.classList.toggle("ambient", ambient !== null);

const scene = (): VillageScene | null => game.scene.getScene("village") as VillageScene | null;
const residents = (): VillageScene["residents"] => scene()?.residents;

// --- Selection and the windows ---------------------------------------------

let selected: string | null = null;
let details: AgentDetails | null = null;
/** The selected agent's day so far, from the village record. */
let history: HistoryItem[] = [];
const panels = new Panels(
  document.getElementById("panels")!,
  (id) => select(id, true),
  (characterId) => sound.blip(characterId),
  sendMessage,
  // While typing, the village's keyboard shortcuts (and Phaser's hold on those keys) stand down.
  (typing) => {
    const keyboard = scene()?.input.keyboard;
    if (!keyboard) return;
    keyboard.enabled = !typing;
    if (typing) keyboard.disableGlobalCapture();
    else keyboard.enableGlobalCapture();
  },
  (agentId, name) => {
    if (demo) return;
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/name`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => {});
  },
  (agentId, accept, shown) => {
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/notes`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // What was on screen goes back with the answer, so only that can be kept.
      body: JSON.stringify({ accept, shown }),
    }).catch(() => {});
  },
  (agentId, name) => {
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/project`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }).catch(() => {});
  },
  (agentId, relayId, send, text) => {
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/relays/${relayId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ send, text }),
    }).catch(() => {});
  },
  (agentId, service, accept, id) => {
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/connections/${service}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accept, id }),
    }).catch(() => {});
  },
  (agentId, draftId, send, text) => {
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/outbox/${draftId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ send, text }),
    }).catch(() => {});
  },
  (environmentId, taskId, keep) => {
    void hubFetch(`/environments/${encodeURIComponent(environmentId)}/settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ task: { id: taskId, keep } }),
    }).catch(() => {});
  },
  async (askId, reply) => {
    try {
      const response = await hubFetch(`/asks/${askId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(reply) });
      if (response.ok) return null;
      if (response.status === 403) return UNPAIRED;
      return ((await response.json()) as { problem?: string }).problem ?? "That could not be answered from here.";
    } catch {
      return "The hub is not answering.";
    }
  },
  (agentId, issueId, action) => {
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/issues/${issueId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) })
      .catch(() => {})
      .then(() => loadDetails());
  },
  (agentId, action) => {
    void hubFetch(`/agents/${encodeURIComponent(agentId)}/manage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) })
      .catch(() => {})
      .then(() => loadDetails());
  },
);

/** What villagers are asking right now, in every environment. */
const asks: AskView[] = [];
const unpairedEl = document.getElementById("unpaired")!;
unpairedEl.title = UNPAIRED;
if (!demo) void isPaired().then((paired) => (unpairedEl.hidden = paired !== false));

/** Send what the user typed to an agent. Resolves to a problem to show, or null. */
async function sendMessage(agentId: string, text: string): Promise<string | null> {
  if (demo) return "This is the demo village: nobody is really here.";
  try {
    const response = await hubFetch(`/agents/${encodeURIComponent(agentId)}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
    return response.ok ? null : (((await response.json()) as { error?: string }).error ?? "The message was not sent.");
  } catch {
    return "The hub is not answering.";
  }
}

/** Everyone in the party list: permanent residents first, then sessions in order of arrival. */
const mains = (): Agent[] =>
  [...agents.values()].filter((agent) => agent.kind !== "subagent").sort((a, b) => Number(b.kind === "resident") - Number(a.kind === "resident") || a.startedAt - b.startedAt);

function render(): void {
  // A resident that has left the village takes its windows with it.
  if (selected && (!agents.has(selected) || (residents() && !residents()!.positionOf(selected)))) {
    selected = null;
    details = null;
    residents()?.select(null);
    scene()?.follow(null);
  }
  const all = [...agents.values()];
  panels.renderParty(
    mains().map((agent) => ({
      agent,
      character: residents()?.characterOf(agent.id) ?? null,
      helpers: all.filter((other) => other.sessionId === agent.sessionId && other.kind === "subagent" && other.status !== "done").length,
      helperWaiting: all.some((other) => other.sessionId === agent.sessionId && other.kind === "subagent" && other.status === "waiting"),
    })),
    selected,
  );
  const agent = selected ? agents.get(selected) ?? null : null;
  const actions = agent ? feed.filter((item) => item.agentId === agent.id).slice(-RECENT_SHOWN).reverse() : [];
  const post = agent ? mail.filter((item) => item.to === agent.id || (item.from.kind === "agent" && item.from.id === agent.id)).slice(-MAIL_SHOWN).reverse() : [];
  panels.renderSelected(agent, agent ? residents()?.characterOf(agent.id) ?? null : null, details, actions, Date.now(), post, history, asks);
  residents()?.setMailWaiting(new Set(mail.filter((item) => item.deliveredAt === null).map((item) => item.to)));

  const sessions = all.filter((a) => a.kind === "main").length;
  const helpers = all.filter((a) => a.kind === "subagent").length;
  countsEl.textContent = `${sessions} session${sessions === 1 ? "" : "s"} · ${helpers} subagent${helpers === 1 ? "" : "s"}`;
  // A village with no sessions says how to get one, until the first walks in or the note is hidden.
  emptyEl.hidden = demo || !snapshotSeen || sessions > 0 || emptyHidden;
  const folder = environments.find((candidate) => candidate.id === environment)?.folder;
  emptyFolderEl.textContent = folder ?? "";
  emptyWhereEl.hidden = !folder;
  emptyCommandEl.textContent = `npm run hooks -- install ${environments.length > 1 ? `--env ${environment ?? ""}` : "--scope user"}`;
  const waiting = all.filter((a) => a.status === "waiting").length;
  waitingEl.hidden = waiting === 0;
  waitingEl.textContent = `${waiting} waiting on you`;
  document.title = waiting > 0 ? `(${waiting}) Agentville` : "Agentville";
  sound.waiting(waiting);

  // One button per environment; another environment's button counts who is waiting there.
  environmentsEl.hidden = environments.length < 2;
  environmentsEl.replaceChildren(
    ...environments.map(({ id, name, folder }) => {
      const blocked = [...everyone.values()].filter((agent) => agent.environment === id && agent.status === "waiting").length;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = blocked > 0 && id !== environment ? `${name} (${blocked})` : name;
      button.className = `${id === environment ? "current" : ""}${blocked > 0 && id !== environment ? " blocked" : ""}`;
      button.title = `Claude Code sessions that use ${folder}`;
      button.addEventListener("click", () => showEnvironment(id, true));
      return button;
    }),
  );
}

/** Fill the village with one environment's agents. */
function showEnvironment(id: string, remember: boolean): void {
  environment = id;
  if (remember) localStorage.setItem(ENVIRONMENT_STORE, id);
  agents.clear();
  for (const agent of everyone.values()) if (agent.environment === id) agents.set(agent.id, agent);
  selected = null;
  details = null;
  settingsPanel.follow();
  residents()?.select(null);
  scene()?.follow(null);
  residents()?.apply({ type: "snapshot", environments, agents: [...agents.values()], feed: [], mail: [], asks: [] });
  render();
}

async function loadDetails(): Promise<void> {
  const id = selected;
  if (!id) return;
  let found: AgentDetails | null = null;
  if (demo) {
    found = demoDetails(agents.get(id));
  } else {
    try {
      const response = await hubFetch(`/agents/${encodeURIComponent(id)}/details`);
      found = response.ok ? ((await response.json()) as AgentDetails) : null;
    } catch {
      found = null;
    }
  }
  let day: HistoryItem[] = [];
  if (!demo) {
    try {
      const response = await hubFetch(`/agents/${encodeURIComponent(id)}/history`);
      if (response.ok) day = (await response.json()) as HistoryItem[];
    } catch {
      day = [];
    }
  }
  if (selected !== id) return; // the selection moved on while this was loading
  details = found;
  history = day;
  render();
}

function select(id: string | null, moveCamera: boolean): void {
  if (id !== selected) details = null;
  if (id !== selected) history = [];
  if (id !== selected && id !== null) sound.play("select");
  selected = keepIfPresent(id, agents.keys());
  residents()?.select(selected);
  if (moveCamera || selected === null) scene()?.follow(selected);
  render();
  void loadDetails();
}

if (ambient) {
  const bannerEl = document.getElementById("ambient-waiting")!;
  let watching: string | null = null;
  let since = 0;
  // Start once the scene has finished setting up: it fits the camera to the whole
  // village as its last step, which would undo a close-up made before then.
  game.events.once(RESIDENTS_READY, () => window.setTimeout(() => window.setInterval(() => {
    const view = scene();
    if (!view) return;
    const all = [...agents.values()];
    const now = Date.now();
    const next = ambientFocus(all, watching, since, now, ambient.dwellMs);
    if (next !== watching) {
      watching = next;
      since = now;
      if (next) view.closeUp(next);
      else view.overview();
    }
    const waiting = all.filter((agent) => agent.kind === "main" && agent.status === "waiting").length + new Set(all.filter((agent) => agent.kind === "subagent" && agent.status === "waiting").map((agent) => agent.sessionId)).size;
    bannerEl.hidden = waiting === 0;
    bannerEl.textContent = waiting === 1 ? "1 waiting on you" : `${waiting} waiting on you`;
    // Dimmed in the quiet hours, unless someone needs you.
    document.body.classList.toggle("dim", waiting === 0 && isQuiet(new Date().getHours(), ambient.quiet));
  }, 1000), 0));
}

window.setInterval(() => {
  if (selected) void loadDetails();
  else render(); // keeps "here for" and the tab title fresh
}, DETAILS_EVERY_MS);

// The help line folds down to a "? Help" tab, by a click or H; the choice is remembered.
const hint = document.getElementById("hint")!;
const HINT_FOLDED = "agentville.helpFolded";
function foldHint(folded: boolean): void {
  hint.classList.toggle("folded", folded);
  hint.title = folded ? "Show the help (H)" : "Hide the help (H)";
  localStorage.setItem(HINT_FOLDED, folded ? "1" : "");
}
foldHint(localStorage.getItem(HINT_FOLDED) === "1");
hint.addEventListener("click", () => {
  foldHint(!hint.classList.contains("folded"));
  hint.blur(); // so the next key press goes to the village, not the button
});

// Settings for the environment in view: opened from the header, or from a resident's status window.
const settingsPanel = new SettingsPanel(document.getElementById("settings")!, () => environment);
document.getElementById("settings-button")!.addEventListener("click", () => settingsPanel.toggle());
window.addEventListener("agentville:settings", (event) => settingsPanel.show((event as CustomEvent<"mayor" | "messenger">).detail));

window.addEventListener("keydown", (event) => {
  const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
  if ((event.key === "h" || event.key === "H") && !typing) foldHint(!hint.classList.contains("folded"));
  if (event.key === "Escape") select(null, false);
  if (event.key === "m" || event.key === "M") void sound.setOn(!sound.settings.on);
  if ((event.key === "p" || event.key === "P") && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) panels.toggleParty();
  if (event.key === "Tab") {
    event.preventDefault();
    select(cycle(mains().map((agent) => agent.id), selected, event.shiftKey ? -1 : 1), true);
  }
});

// --- Sound controls ---------------------------------------------------------

const soundButton = document.getElementById("sound")!;
const mixer = document.getElementById("mixer")!;
const sliders = [...mixer.querySelectorAll<HTMLInputElement>("input[data-channel]")];

sound.onChange = () => {
  soundButton.textContent = sound.settings.on ? "Sound on" : "Sound off";
  soundButton.classList.toggle("on", sound.settings.on);
  for (const slider of sliders) slider.value = String(sound.settings[slider.dataset.channel as Channel]);
};
sound.onChange();
// The saved choice cannot start audio by itself: the browser needs a click or key press first.
if (sound.settings.on) {
  sound.settings.on = false;
  sound.onChange();
  const resume = (): void => void sound.setOn(true);
  window.addEventListener("pointerdown", resume, { once: true });
}
soundButton.addEventListener("click", (event) => {
  event.stopPropagation();
  if (!sound.settings.on) void sound.setOn(true);
  mixer.hidden = !mixer.hidden;
});
document.getElementById("mute")!.addEventListener("click", () => void sound.setOn(!sound.settings.on));
for (const slider of sliders) {
  slider.addEventListener("input", () => sound.setVolume(slider.dataset.channel as Channel, Number(slider.value)));
}
mixer.addEventListener("pointerdown", (event) => event.stopPropagation());
window.addEventListener("pointerdown", () => (mixer.hidden = true));

// Places get louder as the camera nears them; the bell keeps ringing while someone waits.
window.setInterval(() => {
  const village = scene();
  if (village?.residents) sound.listen(village.view());
  sound.waiting([...agents.values()].filter((agent) => agent.status === "waiting").length);
}, 200);

// --- Hub messages ------------------------------------------------------------

function receive(message: HubMessage): void {
  switch (message.type) {
    case "snapshot": {
      snapshotSeen = true;
      environments = message.environments;
      everyone.clear();
      for (const agent of message.agents) everyone.set(agent.id, agent);
      feed.splice(0, feed.length, ...message.feed);
      mail.splice(0, mail.length, ...message.mail);
      asks.splice(0, asks.length, ...message.asks);
      // Keep the remembered environment if it is still configured; otherwise show the first.
      const known = environments.some((candidate) => candidate.id === environment);
      showEnvironment(known ? environment! : (environments[0]?.id ?? "default"), false);
      return;
    }
    case "agent-upsert":
      everyone.set(message.agent.id, message.agent);
      if (message.agent.environment !== environment) return render();
      agents.set(message.agent.id, message.agent);
      // A permanent resident's reply and briefing arrive with its change of state.
      if (message.agent.kind === "resident" && message.agent.id === selected) void loadDetails();
      // The Mayor's offer to manage a villager arrives with a change to it; fetching again when it stops shows it at once.
      else if (message.agent.id === selected && message.agent.status !== "working") void loadDetails();
      break;
    case "ask":
      if (!asks.some((ask) => ask.id === message.ask.id)) asks.push(message.ask);
      break;
    case "ask-closed": {
      const at = asks.findIndex((ask) => ask.id === message.id);
      if (at >= 0) asks.splice(at, 1);
      break;
    }
    case "agent-remove":
      everyone.delete(message.id);
      if (!agents.delete(message.id)) return render();
      break;
    case "mail": {
      const at = mail.findIndex((item) => item.id === message.mail.id);
      if (at >= 0) mail[at] = message.mail;
      else mail.push(message.mail);
      // Newly posted: a wisp carries it, from the sender or (for your own) from the wellspring.
      if (message.mail.environment === environment) {
        const where = residents()?.positionOf(message.mail.to) ?? null;
        if (at < 0) {
          residents()?.courier(message.mail.from.kind === "agent" ? message.mail.from.id : null, message.mail.to);
          sound.play("send");
        } else if (message.mail.deliveredAt !== null) sound.play("letter", where);
      }
      return render();
    }
    case "courier":
      if (message.environment === environment) {
        residents()?.courier(message.from, message.to);
        sound.play("send", residents()?.positionOf(message.from) ?? null);
      }
      return;
    case "notice":
      showNotice(message);
      break;
    case "feed-item":
      feed.push(message.item);
      if (feed.length > FEED_KEPT) feed.splice(0, feed.length - FEED_KEPT);
      if (message.item.environment !== environment) return;
      break;
    default:
      return;
  }
  residents()?.apply(message);
  render();
}

// Messages can arrive before the scene has loaded its art; catch up when it is ready.
game.events.once(RESIDENTS_READY, () => {
  scene()!.onPick = (id) => select(id, true);
  residents()!.onEvent = (kind, at) => sound.play(kind, at);
  if (demo) {
    const made = demoAgents(demoCount);
    receive({ type: "snapshot", environments: [{ id: "demo", name: "Demo", folder: "" }], agents: made, feed: [], mail: [], asks: [] });
    // `/?demo=8&busy` gives them a changing stream of work, to watch behaviour without live sessions.
    if (query.has("busy")) startBusyDemo(made, receive);
  } else {
    residents()?.apply({ type: "snapshot", environments, agents: [...agents.values()], feed: [], mail: [], asks: [] });
    render();
  }
});

const sayToHub = connectHub(
  (message) => {
    if (!demo) receive(message);
  },
  (connected) => {
    statusEl.textContent = connected ? "Hub connected" : "Hub disconnected. Retrying...";
    statusEl.className = connected ? "up" : "down";
    if (connected) announceNotices();
  },
);

// --- Notifications -----------------------------------------------------------
//
// Shown by this page, when the browser allows it, so that clicking one opens
// the village at whoever it is about. While no page is doing so, the hub asks
// macOS to show them instead, and those cannot be made to open the village.

const NOTICES_STORE = "agentville.notices";
const noticesButton = document.getElementById("notices")!;
const canNotify = "Notification" in window;
const noticesOn = (): boolean => canNotify && !demo && Notification.permission === "granted" && localStorage.getItem(NOTICES_STORE) !== "0";

/** Tell the hub whether this page shows notifications, and say so in the header. */
function announceNotices(): void {
  sayToHub({ type: "notifier", on: noticesOn() });
  noticesButton.hidden = !canNotify || demo;
  if (!canNotify) return;
  const blocked = Notification.permission === "denied";
  noticesButton.textContent = noticesOn() ? "Notices here" : "Notices by macOS";
  noticesButton.classList.toggle("on", noticesOn());
  noticesButton.title = blocked
    ? "This browser has blocked notifications from this page. Allow them in its site settings to have notices open the village when clicked."
    : noticesOn()
      ? "Notifications come from this page: clicking one opens the village at the villager it is about. Click to have macOS show them instead."
      : "Notifications are shown by macOS, and clicking one cannot open the village. Click to have this page show them instead.";
}

noticesButton.addEventListener("click", () => {
  if (!canNotify || Notification.permission === "denied") return;
  if (Notification.permission === "default") {
    localStorage.setItem(NOTICES_STORE, "1");
    void Notification.requestPermission().then(announceNotices);
    return;
  }
  localStorage.setItem(NOTICES_STORE, noticesOn() ? "0" : "1");
  announceNotices();
});

function showNotice(notice: Extract<HubMessage, { type: "notice" }>): void {
  if (!noticesOn()) return;
  // The same notice reaches every open village page; one tag means it is shown once.
  const shown = new Notification(notice.title, { body: notice.body, tag: `agentville-${notice.id}` });
  shown.addEventListener("click", () => {
    window.focus();
    if (notice.environment && notice.environment !== environment && environments.some((candidate) => candidate.id === notice.environment)) showEnvironment(notice.environment, true);
    if (notice.agentId && agents.has(notice.agentId)) select(notice.agentId, true);
    shown.close();
  });
}

document.getElementById("empty-close")!.addEventListener("click", () => {
  emptyHidden = true;
  render();
});
