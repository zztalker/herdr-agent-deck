// harness-overview: the pure parts (config, shell arguments, text, columns). Tested in board.test.mjs.

// Relative to the app folder (appHome()). Kept out of layouts/ and mods/ so it is never pushed with them.
export const CONFIG_PATH = "data/harness-overview/config.json";
const EVERY = 120;

// {command, every, on} from the config file's text; null (no board) without a command.
export function parseConfig(text) {
  let c;
  try { c = JSON.parse(text ?? ""); } catch { return null; }
  const command = typeof c?.command === "string" ? c.command.trim() : "";
  if (!command) return null;
  const every = Number.isFinite(c.every) ? Math.max(30, c.every) : EVERY;
  const name = (v, d) => (typeof v === "string" && v.trim() ? v.trim() : d);
  return { command, every, on: typeof c.on === "string" && c.on ? c.on : null,
    // where ⌘⇧H shows the board: "dialog" (default) or "docked" (the Harness board tab of dockedLayout);
    // Undock goes back to `layout`
    open: c.open === "docked" ? "docked" : "dialog",
    dockedLayout: name(c.docked_layout, "agent-deck"), layout: name(c.layout, "agent-deck") };
}

// `sh` arguments: the command as written (so `~` and PATH work), every argument as its own word.
export const shellArgs = (command, args) => ["-c", `${command} "$@"`, "hboard", ...args];

// Markdown to one plain line's worth of text: bold, italics and code marks go, a link keeps its text.
export function plain(md) {
  return (md ?? "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^\w*])\*([^*\n]+)\*(?![\w*])/g, "$1$2")
    .trim();
}

const NEEDS = ["Urgent", "Decide"];
const REVIEWS = ["Ready to merge", "On review"];
const TASK_ORDER = { "Waiting on you": 0, Active: 1 };

// --- sort by date -----------------------------------------------------------------------

// The Sort button cycles these; null keeps the board's own order (by type, then as the script lists them).
export const SORTS = [
  { key: null, label: "Sort: board", tip: "Cards in the board's order: by type (urgent before decisions…). Press: oldest first" },
  { key: "oldest", label: "Sort: oldest first", tip: "Each column oldest first, by its newest message (a blocked card: when it was blocked). Press: newest first" },
  { key: "newest", label: "Sort: newest first", tip: "Each column newest first. Press: the board's order" },
];
export function nextSort(key) {
  const i = SORTS.findIndex((s) => s.key === key);
  return i < 0 ? "oldest" : SORTS[(i + 1) % SORTS.length].key;
}

// A card's date as "YYYY-MM-DD HH:MM" (UTC), whatever field carries it: a card's `since` (ISO), a subtask
// row's `updated` ("… UTC"), a blocked row's `block.since`, a thread's `sent` ("ID @ ISO"). "" when none.
export function cardDate(x) {
  const raw = (x?.column === "Blocked" && x.block?.since) || x?.since || x?.updated || x?.block?.since
    || (typeof x?.sent === "string" ? x.sent.split(" @ ")[1] : "") || "";
  const m = String(raw).match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}` : "";
}

// Sorted copy (stable: equal dates keep their order); undated cards go last either way.
export function sortByDate(list, order) {
  if (order !== "oldest" && order !== "newest") return list;
  const sign = order === "oldest" ? 1 : -1;
  return [...list].sort((a, b) => {
    const da = cardDate(a), db = cardDate(b);
    if (!da || !db) return (da ? 0 : 1) - (db ? 0 : 1);
    return sign * da.localeCompare(db);
  });
}

// What each column of the view shows; keep(x) filters cards (items, tasks, batches); order: a SORTS key.
export function columns(data, keep = () => true, order = null) {
  const c = boardColumns(data, keep);
  for (const k of ["needs", "asked", "reviews", "fyi", "tasks", "parked", "closed", "answered", "waiting"]) c[k] = sortByDate(c[k], order);
  return c;
}

function boardColumns(data, keep) {
  const sections = data?.sections ?? [];
  const items = (cols) => cols.flatMap((c) => sections.filter((s) => s.column === c).flatMap((s) => s.items)).filter(keep);
  const tasks = (data?.tasks ?? []).filter((t) => t.column in TASK_ORDER).filter(keep)
    .sort((a, b) => TASK_ORDER[a.column] - TASK_ORDER[b.column]);
  const batches = (data?.batches ?? []).filter(keep);
  // A Needs-you or Reviews card you asked about (or sent your OK on) waits on the harness, not on
  // you, until the manager answers or takes it off its list: it shows under In progress ("asked").
  // An answered one stays where it is: the answer is yours to read, Answer again or OK.
  const needs = items(NEEDS);
  const reviews = items(REVIEWS);
  const waits = (i) => Boolean(i.question) && i.question !== "answered";
  return {
    needs: needs.filter((i) => !waits(i)),
    asked: [...needs, ...reviews].filter(waits),
    reviews: reviews.filter((i) => !waits(i)),
    fyi: items(["FYI"]),
    tasks,
    // Subtasks you (or their agent) parked: they wait for something; oldest block first.
    parked: (data?.tasks ?? []).filter((x) => x.column === "Blocked").filter(keep)
      .sort((a, b) => (a.block?.since ?? "").localeCompare(b.block?.since ?? "")),
    // Done and closed subtasks, newest first: a list under FYI, each with Details.
    closed: (data?.tasks ?? []).filter((x) => x.column === "Closed").filter(keep)
      .sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "")),
    blocked: data?.blocked ?? [],
    answered: batches.filter((b) => b.status === "answered"),
    waiting: batches.filter((b) => b.status === "waiting" || b.status === "ok-sent"),
  };
}

// Every typed word appears somewhere in the card, in any case.
export function matches(words, x) {
  if (!words.length) return true;
  const text = [x.id, x.group, x.text, x.task, x.title, x.state, x.last, x.goal, x.sent, x.address, x.question,
    ...Object.values(x.harness ?? {}),
    ...(x.tasks ?? []), ...(x.sessions ?? []).map((s) => s.address),
    ...(x.entries ?? []).flatMap((e) => [e.name, e.quote, ...(e.questions ?? []), ...(e.answers ?? []).map((a) => a.body)])]
    .filter(Boolean).join(" ").toLowerCase();
  return words.every((w) => text.includes(w.toLowerCase()));
}

// --- links in card text ------------------------------------------------------------------

const MD_LINK = /\[[^\]]*\]\([^)]*\)|<https?:\/\/[^>\s]+>/g;
const TOKEN = /(https?:\/\/[^\s<>()\[\]]+)|((?<![\w/.-])[\w.-]+\/t\d+[a-z]?(?![\w-]))|((?<![\w/.-])t\d+[a-z]?(?![\w-]))/g;

// Markdown for TextView: bare URLs become links named by shortTitle (app!183, app job N…); the session addresses the card lists become
// `session:<address>` links (in code spans too), and a bare `tN` when exactly one of them ends in /tN.
export function linkify(md, sessions) {
  const full = new Set((sessions ?? []).map((s) => s.address));
  const short = new Map();
  for (const a of full) {
    const t = a.slice(a.lastIndexOf("/") + 1);
    short.set(t, short.has(t) ? null : a);
  }
  // An address the card doesn't list (the same machine under another name) goes by its tN.
  const target = (word) => (full.has(word) ? word : short.get(word.slice(word.lastIndexOf("/") + 1)) ?? null);
  const plainPart = (text) => text.replace(TOKEN, (m, url, addr, bare) => {
    if (url) {
      const tail = url.match(/[.,;:!?]+$/)?.[0] ?? "";
      const link = url.slice(0, url.length - tail.length);
      return `[${shortTitle(link)}](${link})${tail}`;
    }
    const to = target(addr ?? bare);
    return to ? `[${m}](session:${to})` : m;
  });
  const textPart = (text) => text.split(/(`[^`]*`)/).map((p, i) => {
    if (i % 2 === 0) return plainPart(p);
    const to = target(p.slice(1, -1));
    return to ? `[${p.slice(1, -1)}](session:${to})` : p;
  }).join("");
  let out = "", last = 0;
  for (const m of (md ?? "").matchAll(MD_LINK)) {
    out += textPart(md.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + textPart((md ?? "").slice(last));
}

// A web link in card text, the reader or the Details tab asks what to do with it (Open / Copy / Show)
// through Herdr's link-actions menu, as a ⌘-clicked terminal link does.
// Only on a ⌘-click (Ctrl-click off macOS), as in a terminal. TextView's link callback carries no
// modifiers and swallows the press, so the window's mouse release is recorded ({modifiers, at})
// and judged here.
export function linkPress(release, now, mac) {
  if (!release || now - release.at > 2000) return false;
  return Boolean(mac ? release.modifiers?.platform : release.modifiers?.control);
}

export function linkMenu(url) {
  return { mod: "link-actions", kind: "popup", at: "pointer", width: 320, height: 150,
    props: { view: "menu", link: { kind: "url", raw: url, url },
      source: { terminal: null, machine: null, cwd: null, pane: null, tab: null, space: null } } };
}

// The first `n` visible characters of markdown, never cutting inside a link, an autolink or code;
// an odd `**` is closed. {text, cut}.
export function cutMarkdown(md, n) {
  const tok = /\[([^\]]*)\]\([^)]*\)|<(https?:\/\/[^>\s]+)>|`([^`]*)`|\*+|[\s\S]/g;
  let seen = 0;
  for (const m of md.matchAll(tok)) {
    seen += m[0].startsWith("*") ? 0 : (m[1] ?? m[2] ?? m[3] ?? m[0]).length;
    const end = m.index + m[0].length;
    if (seen >= n && end < md.length) {
      let text = md.slice(0, end).trimEnd();
      if ((text.match(/\*\*/g) ?? []).length % 2) text += "**";
      return { text: text + "…", cut: true };
    }
  }
  return { text: md, cut: false };
}

// --- task filter ---------------------------------------------------------------------------

export const NO_TASK = "\u0000none";
const tagsOf = (x) => x.tasks ?? (x.task ? [x.task] : []);

// {tasks: [[name, cards]], none}: every card (items, tasks, question batches, blocked sessions).
// Every task any card carries, sorted; the counts are of the cards waiting on you: Needs you +
// Reviews as shown (not the asked ones, which sit in In progress). `none`: such cards with no
// task; `all`: every such card.
export function taskOptions(data) {
  const cards = [...(data?.sections ?? []).flatMap((s) => s.items), ...(data?.tasks ?? []), ...(data?.batches ?? []), ...(data?.blocked ?? [])];
  const n = new Map();
  for (const c of cards) for (const t of tagsOf(c)) n.set(t, 0);
  const c = columns(data ?? {});
  const yours = [...c.needs, ...c.reviews];
  let none = 0;
  for (const x of yours) {
    const tags = [...new Set(tagsOf(x))];
    if (!tags.length) none++;
    for (const t of tags) n.set(t, n.get(t) + 1);
  }
  return { tasks: [...n].sort((a, b) => a[0].localeCompare(b[0])), none, all: yours.length };
}

// null: every card; NO_TASK: cards with no task; else cards of that task.
export function keepTask(filter, x) {
  if (filter === null) return true;
  const tags = tagsOf(x);
  return filter === NO_TASK ? tags.length === 0 : tags.includes(filter);
}

// --- the drafts dialog -----------------------------------------------------------------------

// Draft notes grouped by the card they are about, in the order first seen.
export function draftGroups(draft) {
  const groups = new Map();
  for (const n of draft ?? []) {
    if (!groups.has(n.qkey)) {
      const col = n.column ?? n.where ?? "";
      groups.set(n.qkey, { qkey: n.qkey, title: n.id ?? n.name ?? n.key ?? n.qkey,
        where: n.group ? `${col} · ${n.group}` : col, excerpt: n.excerpt ?? "", notes: [] });
    }
    groups.get(n.qkey).notes.push(n);
  }
  return [...groups.values()];
}

// --- readable titles ---------------------------------------------------------------------------

// A link as people name it: app!183 (merge request), tool#12 (PR / issue), app job N, ABC-123
// (tracker key); else host/…/last part. Anything that isn't a URL stays as it is.
export function shortTitle(name) {
  const s = name ?? "";
  let u;
  try { u = new URL(s); } catch { return s; }
  if (!/^https?:$/.test(u.protocol)) return s;
  const parts = u.pathname.split("/").filter(Boolean);
  const at = (word) => parts.indexOf(word);
  const project = (i) => parts[(parts[i - 1] === "-" ? i - 2 : i - 1)] ?? u.host;
  for (const [word, mark] of [["merge_requests", "!"], ["pull", "#"], ["issues", "#"]]) {
    const i = at(word);
    if (i > 0 && /^\d+$/.test(parts[i + 1] ?? "")) return `${project(i)}${mark}${parts[i + 1]}`;
  }
  for (const word of ["jobs", "pipelines"]) {
    const i = at(word);
    if (i > 0 && /^\d+$/.test(parts[i + 1] ?? "")) return `${project(i)} ${word.slice(0, -1)} ${parts[i + 1]}`;
  }
  const key = u.pathname.match(/\/browse\/([A-Z][A-Z0-9]+-\d+)/);
  if (key) return key[1];
  return parts.length ? `${u.host}/…/${parts[parts.length - 1]}` : u.host;
}

// Every session the board names, once: so text outside cards (question quotes) can link them too.
export function knownSessions(data) {
  const seen = new Map();
  const add = (s) => { if (s?.address && !seen.has(s.address)) seen.set(s.address, s); };
  for (const s of data?.sections ?? []) for (const i of s.items ?? []) (i.sessions ?? []).forEach(add);
  for (const t of data?.tasks ?? []) (t.sessions ?? []).forEach(add);
  for (const b of data?.blocked ?? []) add({ address: b.address, status: "blocked" });
  add(data?.manager);
  return [...seen.values()];
}

// --- Ask on tasks and blocked sessions -------------------------------------------------------

// The KEY the Ask button passes for a task card (its own `key` if the script gives one) and for a
// blocked session; the script turns it into a question with that task's / session's context.
export const taskKey = (x) => x.key ?? `task|${x.task}`;
// A task card's name: its subtask `id` when the script gives one (several cards per task), else its task.
export const taskLabel = (x) => x.id ?? x.task;
// Details' foot: Question writes to the subtask's agent (via the manager), as Ask on its card does.
export const detailActs = (sid) => ({ ask: { key: `subtask|${sid}`, label: "Question", title: sid } });
export const sessionKey = (b) => `session|${b.address}`;
export const notesFor = (draft, key) => (draft ?? []).filter((n) => n.qkey === key);

// --- the whole thread of a question, for the reader ------------------------------------------------

// Every entry about `name` across the batches, oldest batch first, each with its batch's sent / status.
export function threadOf(batches, name) {
  return (batches ?? []).flatMap((b) => b.entries.filter((e) => e.name === name).map((e) => ({ ...e, sent: b.sent, status: b.status })))
    .sort((a, b) => a.sent.localeCompare(b.sent));
}

// The thread as markdown: where it was asked from and what about (the first real quote), then the
// batches newest first, each as one timeline of its questions and answers, newest first: an answer
// sits above the question it answers. `format` shapes each text (formatText in the page).
export function threadMarkdown(name, entries, format = (x) => x) {
  const out = [];
  const where = entries.find((e) => e.where)?.where;
  const quote = entries.map((e) => e.quote).find((q) => q && !/^follow-up to batch/i.test(q));
  if (where) out.push(`**Asked from ${where}**`, "");
  if (quote) out.push(format(quote).split("\n").map((l) => `> ${l}`).join("\n"), "");
  for (const e of [...entries].reverse()) {
    out.push(`### Batch ${e.sent} · ${e.status}`, "");
    for (const m of timeline(e)) {
      if (m.q !== undefined) {
        const t = m.q.match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
        out.push(t ? `**❓ [${t[1]}]** ${format(t[2])}` : `**❓** ${format(m.q)}`, "");
      } else out.push(`**${m.a.head}**`, "", format(m.a.body), "");
    }
  }
  while (out[out.length - 1] === "") out.pop();
  return out.join("\n");
}

// An entry's questions and answers, newest first, by the "YYYY-MM-DD HH:MM" each starts with (a
// question's text, an answer's head). One without a full date (an old "Answer [09:30]") takes the
// date of the message before it, so it stays next to what it answers, above it.
const STAMP_RE = /\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/;
function timeline(e) {
  let prev = "";
  const items = [...(e.questions ?? []).map((q) => ({ q, text: q })), ...(e.answers ?? []).map((a) => ({ a, text: a.head }))]
    .map((m, n) => {
      const at = (m.text ?? "").slice(0, 40).match(STAMP_RE)?.[0].replace("T", " ") ?? prev;
      prev = at;
      return { ...m, at, n };
    });
  return items.sort((x, y) => (x.at === y.at ? y.n - x.n : x.at < y.at ? 1 : -1));
}

// A question card's short text: the newest answer when there is one, else the newest question
// (its "[stamp]" dropped). The whole thread is one "more" away.
export function entryPreview(e) {
  const a = (e.answers ?? []).at(-1);
  if (a) return `**${a.head}:** ${a.body}`;
  const q = (e.questions ?? []).at(-1);
  return q ? `❓ ${q.replace(/^\[[^\]]+\]\s*/, "")}` : "";
}

// --- render cost --------------------------------------------------------------------------------

// f with its results kept by its (string) arguments, the `size` newest. Render runs on every change
// (each key typed in the filter), so a card's text is linked and cut once, not on every frame.
export function memo(f, size = 2000) {
  const cache = new Map();
  return (...args) => {
    const key = args.join("\u0000");
    if (cache.has(key)) return cache.get(key);
    const v = f(...args);
    cache.set(key, v);
    if (cache.size > size) cache.delete(cache.keys().next().value);
    return v;
  };
}

// --- titles and cut-off text -------------------------------------------------------------------

const firstLinkText = (md) => md.match(/\[([^\]]+)\]\([^)]*\)/)?.[1];

// A queue card's title: its id; else the first bold text in it (a link inside it reads as its
// text), else the first link's text; else its group; else its column.
export function cardTitle(i) {
  if (i.id) return i.id;
  const text = i.text ?? "";
  const bold = text.match(/\*\*([^*]+)\*\*/)?.[1];
  const named = bold ? (firstLinkText(bold) ?? bold.replace(/`/g, "")) : firstLinkText(text);
  return named?.trim() || i.group || i.column;
}

// A question entry's title: a URL name reads as the text its quote links it with, else shortTitle.
export function entryTitle(e) {
  const name = e.name ?? "";
  if (/^https?:\/\//.test(name)) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = (e.quote ?? "").match(new RegExp(`\\[([^\\]]+)\\]\\(${esc}\\)`));
    if (m) return m[1];
  }
  return shortTitle(name);
}

// Text someone cut short (an excerpt) may end inside a link or code span: a cut link shows its text
// and "…", a lone [ or ` goes.
export function repairCut(md) {
  let s = (md ?? "").replace(/\[([^\]]*)\]\([^)]*$/, "$1…").replace(/…+$/, "…");
  const open = s.lastIndexOf("[");
  if (open >= 0 && !s.slice(open).includes("]")) s = s.slice(0, open) + s.slice(open + 1);
  if ((s.match(/`/g) ?? []).length % 2) {
    const last = s.lastIndexOf("`");
    s = s.slice(0, last) + s.slice(last + 1);
  }
  return s;
}

// The timed refresh is due: `every` seconds since the last load, and nobody is typing an answer
// or reading the reader (a re-render under it sent its scroll back to the top). It runs on the
// next tick after they close it.
export function dueRefresh(s, now) {
  return Boolean(s.config) && !s.loading && !s.edit && !s.reader && !s.message && now - (s.loadedAt ?? 0) >= s.config.every * 1000;
}

// What Esc closes: the innermost thing open, the board itself last. The reader sits over
// everything; then the Task menu, the Drafts dialog (its edit box first), the answer box, the filter.
// An answer box opened inside the reader closes before the reader does.
export function escapeStep(s) {
  if (s.reader) return s.edit?.inReader ? "edit" : "reader";
  if (s.message) return "message";
  if (s.taskMenu) return "taskMenu";
  if (s.showDrafts) return s.draftEdit ? "draftEdit" : "drafts";
  if (s.showStats) return "stats";
  if (s.edit) return "edit";
  if (s.blockFor) return "block";
  if (s.okFor) return "okReason";
  if (s.okConfirm) return "ok";
  if (s.query) return "query";
  return "close";
}

// --- the Message button ------------------------------------------------------------------------

// What `tell` sends: "for <task>: <text>"; "" with no task or no text.
export function messageText(task, text) {
  const body = (text ?? "").trim();
  // A Message must name a task: the manager files it as a new subtask of it (harness 04e3437).
  return task && body ? `for ${task}: ${body}` : "";
}

// The task the Message dialog starts on: the one the board shows, else none.
export function messageTask(filter) {
  return filter === null || filter === NO_TASK ? null : filter;
}

// --- ACK -----------------------------------------------------------------------------------------

// ACK: you read an answer and need nothing more, without telling the manager (unlike OK). Kept in
// the page only, by batch and its number of answers, so a new answer brings the batch back.
export function ackKey(b) {
  const n = (b?.entries ?? []).reduce((k, e) => k + (e.answers?.length ?? 0), 0);
  return `${b?.sent}|${n}`;
}

export function splitAcks(batches, acks) {
  const set = new Set(Array.isArray(acks) ? acks : []);
  return { open: batches.filter((b) => !set.has(ackKey(b))), acked: batches.filter((b) => set.has(ackKey(b))) };
}

// The stored ACKs that still match a batch on the board (the rest would only pile up).
export function keepAcks(acks, batches) {
  if (!Array.isArray(acks)) return [];
  const live = new Set(batches.map(ackKey));
  return acks.filter((k) => live.has(k));
}

// The Task menu's height: its rows' own (MENU_ROW each, 1 px apart, 4 px padding, 1 px border),
// up to `cap`; past that the list scrolls. A scroll area needs a definite height: with only a
// max height its rows shrank to fit and the list never scrolled, so the last tasks were cut off.
export const MENU_ROW = 26;
export function menuHeight(rows, cap = 480) {
  return Math.min(rows * MENU_ROW + Math.max(rows - 1, 0) + 8 + 2, cap);
}

// --- Block / Unblock ---------------------------------------------------------------------

// The command a Block (reason: what it waits for) or Unblock (reason null) runs; null: nothing to send.
export function blockArgs(id, reason) {
  if (reason === null || reason === undefined) return ["unblock", id];
  const r = reason.trim();
  return r ? ["block", id, r] : null;
}

// OK on a subtask: `close ID REASON` (inbox/<task>@<ID>@done.txt, the only thing that closes one;
// user rule 2026-12-02). No reason, nothing to send.
export function closeArgs(id, reason) {
  const r = (reason ?? "").trim();
  return r ? ["close", id, r] : null;
}

// A Blocked card's line: what it waits for, and whether your Block / Unblock still waits on the manager.
export function blockLine(b) {
  const who = b?.by === "agent" ? " (its agent blocked it)" : "";
  const pending = b?.pending ? ` · ${b.pending} sent, the manager applies it` : "";
  return `waits for: ${b?.reason || "(not said)"}${who}${pending}`;
}

// --- Details --------------------------------------------------------------------------------

// A name that is a subtask ID (CS-17, ER-1/!88), so it has Details; else null.
export function subtaskId(name) {
  return typeof name === "string" && /^[A-Z][A-Za-z0-9-]*(\/!\d+)?$/.test(name) ? name : null;
}

// `result:<n>` in the Details text: the n-th result file; else null.
export function resultIndex(url) {
  const m = /^result:(\d+)$/.exec(url ?? "");
  return m ? Number(m[1]) : null;
}

// The reader's text for `detail ID`'s answer: its markdown with the agent's session as a link, or the error.
export function detailMarkdown(d) {
  if (!d?.md) return `**Could not read it:** ${d?.error ?? "no answer"}`;
  return linkify(d.md, (d.sessions ?? []).map((address) => ({ address })));
}

// A section behind a toggle (FYI, ACKs): shown when opened, and while a search matches cards in it
// (then the toggle can't hide them: clear the search for that).
export function folded(name, open, searching, n) {
  if (searching && n > 0) return { show: true, label: `${name} (${n}): matches your search`, locked: true };
  return { show: open, label: open ? `Hide ${name} (${n})` : `${name} (${n})`, locked: false };
}

// --- OK and Send --------------------------------------------------------------------------

// OK accepts an answer and closes its thread, so it takes two presses: the first asks (confirm: the
// answer's key), the second on the same answer runs it. `pending`: the key of the OK waiting to be confirmed.
export function okPress(pending, key) {
  return pending === key ? { confirm: null, run: true } : { confirm: key, run: false };
}

// What Send runs: the card's saved drafts plus the typed text; null when there is nothing to send.
export function sendArgs(key, text, hasDrafts) {
  const t = (text ?? "").trim();
  if (!t && !hasDrafts) return null;
  return ["answer", key, ...(t ? [t] : [])];
}

// --- the Harness (stats) view ------------------------------------------------------------------

// The columns of the Harness view, in order: who each subtask waits on (hboard's `stats`).
export const STAT_COLUMNS = [
  { key: "human", label: "Human", tip: "Needs your decision" },
  { key: "review", label: "Review", tip: "On review or ready to merge: yours to check" },
  { key: "progress", label: "In progress", tip: "An agent works on it" },
  { key: "blocked", label: "Blocked", tip: "Parked: waits on something" },
  { key: "closed", label: "Done", tip: "Done or closed" },
];

// One row per task (counts and IDs per column), tasks with the most open work first; and the totals.
export function statsTable(data) {
  const total = Object.fromEntries(STAT_COLUMNS.map((c) => [c.key, 0]));
  const rows = (data?.stats ?? []).map((x) => {
    const ids = Object.fromEntries(STAT_COLUMNS.map((c) => [c.key, x[c.key] ?? []]));
    const n = Object.fromEntries(STAT_COLUMNS.map((c) => [c.key, ids[c.key].length]));
    for (const c of STAT_COLUMNS) total[c.key] += n[c.key];
    return { task: x.task, ids, n, open: n.human + n.review + n.progress + n.blocked };
  }).sort((a, b) => b.open - a.open || a.task.localeCompare(b.task));
  return { rows, total };
}

// --- errors you can copy -------------------------------------------------------------------------

// The toast for a failed action. Clicking it sends `copy-error` to this mod, which copies the text
// (a toast's own text can't be selected).
export function errorToast(text) {
  return { title: "Harness: click to copy the error", body: text || "failed", level: "error", timeout: 15000,
    action: { name: "harness-overview.copy-error" } };
}

// --- where the board lives -----------------------------------------------------------------------

// "dialog": opened by ⌘⇧H (an overlay); "docked": a block in a layout (agent-deck's Harness board
// tab), which has no overlay to close. (A floating Herdr window was tried on 2026-12-07: it stops rendering
// the whole board, about 100 cards, and works only filtered to one task.)
export function boardMode(p) {
  if (p?.reader) return "reader"; // the Details tab: a docked text, not the board
  return p?.overlay ? "dialog" : "docked";
}

// The stack over the main area and its two tabs (layouts/agent-deck.json): Terminals and Harness board.
export const DOCK = { stack: "work-stack", child: "harness-tab", main: "main" };

// config.json text with "open" set, the rest kept; null when the text isn't JSON.
export function withOpen(text, open) {
  let c;
  try { c = JSON.parse(text ?? ""); } catch { return null; }
  return JSON.stringify({ ...c, open }, null, 2) + "\n";
}

// What to do: `why` "start" (the board just loaded its config), "dock" or "undock" (the buttons).
// run: Herdr commands in order; close: close this dialog; save: the "open" to write to config.json.
export function openPlan(cfg, mode, current, why) {
  const tab = ["layout.select", { stack: DOCK.stack, child: DOCK.child }];
  const toDock = [...(current === cfg.dockedLayout ? [] : [["layout.switch", { name: cfg.dockedLayout }]]), tab];
  if (why === "dock") return { run: toDock, close: true, save: "docked" };
  // Undock: back to the terminals (their tab when the board's layout is the same one), then the dialog
  const back = cfg.layout === cfg.dockedLayout ? ["layout.select", { stack: DOCK.stack, child: DOCK.main }] : ["layout.switch", { name: cfg.layout }];
  if (why === "undock") return { run: [back, ["mod.open", { name: "harness-overview" }]], close: false, save: "dialog" };
  if (mode === "dialog" && cfg.open === "docked") return { run: toDock, close: true };
  return { run: [], close: false };
}

// --- a card's preview ----------------------------------------------------------------------------

// A card shows the first `n` visible characters of its text, linked. Cards keep their whole story now
// (one is 28k characters, all of them 250k), and linking every text whole made the first render of a
// docked board run out of time ("interrupted" in linkify). So only a head is linked: up to the first
// whitespace after `head` characters, which never ends inside a bare URL. The whole text is linked when
// "more" opens it. {text, cut}
export function preview(md, sessions, n, head = 1500) {
  const text = md ?? "";
  if (text.length <= head) return cutMarkdown(linkify(repairCut(text), sessions), n);
  const ws = text.slice(head).search(/\s/);
  const end = ws < 0 ? text.length : head + ws;
  const r = cutMarkdown(linkify(repairCut(text.slice(0, end)), sessions), n);
  if (r.cut || end === text.length) return { text: r.text, cut: r.cut || end < text.length };
  let t = r.text.trimEnd();
  if ((t.match(/\*\*/g) ?? []).length % 2) t += "**";
  return { text: t + "…", cut: true };
}

// Cards a column renders before "Show all": a docked board (a layout block) gets less time per render
// than the ⌘⇧H dialog, and all ~140 cards at once ran out of it ("interrupted"). {shown, hidden}
export const CAP = 15;
export function capped(list, all) {
  return all || list.length <= CAP ? { shown: list, hidden: 0 } : { shown: list.slice(0, CAP), hidden: list.length - CAP };
}

// --- a text or Details docked as its own tab ---------------------------------------------------------

// The Details tab of layouts/agent-deck.json (the third tab of work-stack) and the shared value that
// carries what it shows: { docked: what Dock put there | null, undock: {at, title, md, sid?} | null }.
export const READER = { stack: "work-stack", child: "reader-tab", key: "harness-overview.reader" };

// What Dock hands the Details tab: Details by its subtask ID (the tab re-reads it, so result files never go
// through shared state), any other text (a card's "more", one result file) as it is.
export function dockedText(r) {
  if (!r) return null;
  return r.sid ? { sid: r.sid, title: r.title } : { title: r.title, md: r.md };
}

// Is there a node with this id in the layout tree (layout())?
export function hasNode(tree, id) {
  if (!tree || typeof tree !== "object") return false;
  if (tree.id === id) return true;
  return (tree.children ?? []).some((c) => hasNode(c, id));
}

// A text Undock sent back to the board, for a board copy to open in its reader: once per copy (`seen`: the
// `at` it took last), and only within 10 s, so a copy that starts later doesn't pop up an old text.
export function takeUndock(v, seen, now) {
  const u = v?.undock;
  return u && u.at !== seen && now - u.at < 10_000 ? u : null;
}

// --- Details: parts and their short links ---------------------------------------------------

const PART_RE = /^## (Report: .+|Messages\b.*|History|Results)\s*$/;
const MESSAGE_RE = /^\*\*(?:\d{4}-)?(\d\d-\d\d \d\d:\d\d)(?: UTC)? · ([^*]+)\*\*/;

// A Details text (hboard `detail`) cut where the reader's short links jump to: the head (fields),
// each `## Report: …`, `## Messages`, each message in it (`**<stamp> · <who>**`, the `---` between them
// dropped), `## History` and `## Results`. [{label, group: "section" | "message", md}]. Headings inside
// a code block don't count. Any other text is one part, and then the reader shows no links.
export function readerParts(md) {
  const parts = [{ label: "Top", group: "section", lines: [] }];
  let fence = false, inMessages = false;
  for (const line of (md ?? "").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const sec = !fence && PART_RE.exec(line);
    const msg = !fence && inMessages && MESSAGE_RE.exec(line);
    if (sec) {
      inMessages = sec[1].startsWith("Messages");
      parts.push({ label: inMessages ? "Messages" : sec[1], group: "section", lines: [line] });
    } else if (msg) {
      const prev = parts[parts.length - 1].lines;
      while (prev.length && /^(---|\s*)$/.test(prev[prev.length - 1])) prev.pop(); // the separator before it
      parts.push({ label: `${msg[1]} · ${msg[2].trim()}`, group: "message", lines: [line] });
    } else parts[parts.length - 1].lines.push(line);
  }
  if (parts.length === 1) return [{ label: "Top", group: "section", md: md ?? "" }];
  const out = parts.map((p) => ({ label: p.label, group: p.group, md: p.lines.join("\n").replace(/^\n+|\n+$/g, "") }));
  return out.filter((p, i) => i > 0 || p.md); // no empty head
}
