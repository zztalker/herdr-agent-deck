// node --test board.test.mjs  (from this folder)
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig, shellArgs, plain, columns, matches, CONFIG_PATH, linkify, cutMarkdown, taskOptions, keepTask, NO_TASK, draftGroups, shortTitle, knownSessions, taskKey, taskLabel, sessionKey, notesFor, threadOf, threadMarkdown, memo, cardTitle, entryTitle, repairCut, dueRefresh, escapeStep, messageText, messageTask, ackKey, splitAcks, keepAcks, entryPreview, menuHeight, blockArgs, blockLine, subtaskId, resultIndex, detailMarkdown, folded, okPress, sendArgs, closeArgs, statsTable, STAT_COLUMNS, SORTS, nextSort, cardDate, errorToast, boardMode, withOpen, openPlan, DOCK, preview, capped, CAP, dockedText, hasNode, takeUndock, READER, linkMenu, linkPress, detailActs, readerParts } from "./board.js";

// --- config ----------------------------------------------------------------------------

test("no file, bad JSON or no command: no board", () => {
  assert.equal(parseConfig(null), null);
  assert.equal(parseConfig(""), null);
  assert.equal(parseConfig("{nope"), null);
  assert.equal(parseConfig('{"every": 60}'), null);
  assert.equal(parseConfig('{"command": "  "}'), null);
});

test("command with defaults; every is clamped to at least 30 s", () => {
  assert.deepEqual(parseConfig('{"command": "python3 ~/h/hboard.py"}'), { command: "python3 ~/h/hboard.py", every: 120, on: null,
    open: "dialog", dockedLayout: "agent-deck", layout: "agent-deck" });
  const c = parseConfig('{"command": "x", "open": "docked", "docked_layout": "my-docked", "layout": "my-main"}');
  assert.deepEqual([c.open, c.dockedLayout, c.layout], ["docked", "my-docked", "my-main"]);
  assert.equal(parseConfig('{"command": "x", "open": "floating"}').open, "dialog"); // unknown: the dialog
  assert.equal(parseConfig('{"command": "x", "every": 5}').every, 30);
  assert.equal(parseConfig('{"command": "x", "every": "soon"}').every, 120);
  assert.equal(parseConfig('{"command": "x", "on": "vm"}').on, "vm");
});

test("the config lives in the mod's data folder, not in layouts/ or mods/", () => {
  assert.equal(CONFIG_PATH, "data/harness-overview/config.json");
});

test("arguments reach the command as separate words, never re-parsed by the shell", () => {
  assert.deepEqual(shellArgs("python3 ~/h/hboard.py", ["answer", "On review|R3", "it's `ok`; $(rm -rf ~)"]),
    ["-c", 'python3 ~/h/hboard.py "$@"', "hboard", "answer", "On review|R3", "it's `ok`; $(rm -rf ~)"]);
});

// --- text ------------------------------------------------------------------------------

test("plain: markdown marks go, link text stays", () => {
  assert.equal(plain("**`vm/t2`** (security, [app!12](https://x/12)): it *asks* **this**"),
    "vm/t2 (security, app!12): it asks this");
  assert.equal(plain(null), "");
});

// --- columns ---------------------------------------------------------------------------

const item = (column, id, extra = {}) => ({ qkey: `${column}|${id}`, id, column, text: `**${id}** text`, tasks: [], sessions: [], links: [], draft: [], ...extra });
const DATA = {
  sections: [
    { column: "Urgent", items: [item("Urgent", "U1")] },
    { column: "Ready to merge", items: [item("Ready to merge", "M1")] },
    { column: "On review", items: [item("On review", "R1")] },
    { column: "Decide", items: [item("Decide", "D1"), item("Decide", "D2")] },
    { column: "FYI", items: [item("FYI", "F1")] },
    { column: "Resolved", items: [item("Resolved", "X1")] },
  ],
  tasks: [
    { task: "a", column: "Active", sessions: [] },
    { task: "b", column: "Waiting on you", sessions: [] },
    { task: "c", column: "Closed", sessions: [] },
  ],
  batches: [
    { sent: "s1", status: "accepted", entries: [] },
    { sent: "s2", status: "answered", entries: [] },
    { sent: "s3", status: "waiting", entries: [] },
    { sent: "s4", status: "ok-sent", entries: [] },
  ],
  blocked: [{ address: "vm/t2", task: "a" }],
  draft: [{ nid: "n1" }],
};

test("needs you: urgent first, then decisions; reviews: ready to merge, then on review", () => {
  const c = columns(DATA);
  assert.deepEqual(c.needs.map((i) => i.id), ["U1", "D1", "D2"]);
  assert.deepEqual(c.reviews.map((i) => i.id), ["M1", "R1"]);
  assert.deepEqual(c.fyi.map((i) => i.id), ["F1"]);
});

test("a Needs-you or Reviews card waiting on the harness (asked, or OK sent) moves to In progress; an answered one stays, yours to read", () => {
  const data = { sections: [
    { column: "Urgent", items: [item("Urgent", "U1"), item("Urgent", "U2", { question: "waiting" })] },
    { column: "Decide", items: [item("Decide", "D1", { question: "answered" }), item("Decide", "D2"), item("Decide", "D3", { question: "ok-sent" }), item("Decide", "D4", { question: "accepted" })] },
    { column: "Ready to merge", items: [item("Ready to merge", "M1", { question: "answered" })] },
    { column: "On review", items: [item("On review", "R1", { question: "waiting" }), item("On review", "R2")] },
  ] };
  const c = columns(data);
  assert.deepEqual(c.needs.map((i) => i.id), ["U1", "D1", "D2"]);
  assert.deepEqual(c.reviews.map((i) => i.id), ["M1", "R2"]);
  assert.deepEqual(c.asked.map((i) => i.id), ["U2", "D3", "D4", "R1"], "Needs you first, then Reviews");
  assert.deepEqual(columns(data, (x) => x.id === "D3").asked.map((i) => i.id), ["D3"], "the filter applies");
});

test("sort by date: each column oldest first or newest first; the board's own order by default", () => {
  const data = {
    sections: [
      { column: "Urgent", items: [item("Urgent", "U1", { since: "2026-12-10T09:00:00+00:00" })] },
      { column: "Decide", items: [item("Decide", "D1", { since: "2026-12-01T09:00:00+00:00" }), item("Decide", "D2", { since: null })] },
      { column: "On review", items: [item("On review", "R1", { since: "2026-12-05T09:00:00+00:00", question: "waiting" }),
        item("On review", "R2", { since: "2026-11-30T09:00:00+00:00", question: "waiting" })] },
      { column: "FYI", items: [item("FYI", "F1", { since: "2026-12-03T09:00:00+00:00" }), item("FYI", "F2", { since: "2026-12-02T09:00:00+00:00" })] },
    ],
    tasks: [
      { task: "a", id: "A-1", column: "Waiting on you", updated: "2026-12-20 10:00 UTC" },
      { task: "a", id: "A-2", column: "Active", updated: "2026-11-24 13:48 UTC" },
      { task: "a", id: "A-3", column: "Blocked", updated: "2026-12-22 10:00 UTC", block: { since: "2026-12-01 13:38 UTC" } },
      { task: "a", id: "A-4", column: "Blocked", updated: "2026-11-01 10:00 UTC", block: { since: "2026-12-02 13:38 UTC" } },
      { task: "a", id: "A-5", column: "Closed", updated: "2026-12-04 11:26 UTC" },
      { task: "a", id: "A-6", column: "Closed", updated: "2026-12-22 10:14 UTC" },
    ],
  };
  const ids = (c) => Object.fromEntries(["needs", "asked", "fyi", "tasks", "parked", "closed"].map((k) => [k, c[k].map((x) => x.id)]));
  assert.deepEqual(ids(columns(data)), { needs: ["U1", "D1", "D2"], asked: ["R1", "R2"], fyi: ["F1", "F2"], tasks: ["A-1", "A-2"],
    parked: ["A-3", "A-4"], closed: ["A-6", "A-5"] }, "no sort: as before");
  assert.deepEqual(ids(columns(data, undefined, "oldest")), { needs: ["D1", "U1", "D2"], asked: ["R2", "R1"], fyi: ["F2", "F1"],
    tasks: ["A-2", "A-1"], parked: ["A-3", "A-4"], closed: ["A-5", "A-6"] }, "undated last; a blocked card by when it was blocked");
  assert.deepEqual(ids(columns(data, undefined, "newest")), { needs: ["U1", "D1", "D2"], asked: ["R1", "R2"], fyi: ["F1", "F2"],
    tasks: ["A-1", "A-2"], parked: ["A-4", "A-3"], closed: ["A-6", "A-5"] }, "undated last either way");
});

test("sort button: board order, oldest first, newest first, round again; the date is comparable across fields", () => {
  assert.deepEqual(SORTS.map((s) => s.key), [null, "oldest", "newest"]);
  assert.equal(nextSort(null), "oldest");
  assert.equal(nextSort("oldest"), "newest");
  assert.equal(nextSort("newest"), null);
  assert.equal(nextSort("bogus"), "oldest", "an unknown saved value starts over");
  assert.equal(cardDate({ since: "2026-12-01T09:05:00+00:00" }), "2026-12-01 09:05");
  assert.equal(cardDate({ updated: "2026-12-01 09:05 UTC" }), "2026-12-01 09:05");
  assert.equal(cardDate({ updated: "2026-12-22 10:00 UTC", block: { since: "2026-12-01 13:38 UTC" }, column: "Blocked" }), "2026-12-01 13:38");
  assert.equal(cardDate({ sent: "CS-1 @ 2026-11-26T12:30:00+00:00" }), "2026-11-26 12:30");
  assert.equal(cardDate({}), "");
});

test("in progress: tasks waiting on you first, closed ones left out; blocked sessions kept", () => {
  const c = columns(DATA);
  assert.deepEqual(c.tasks.map((t) => t.task), ["b", "a"]);
  assert.deepEqual(c.blocked, [{ address: "vm/t2", task: "a" }]);
});

test("questions: answered ones (yours to OK) before the ones still waiting; accepted left out", () => {
  const c = columns(DATA);
  assert.deepEqual(c.answered.map((b) => b.sent), ["s2"]);
  assert.deepEqual(c.waiting.map((b) => b.sent), ["s3", "s4"]);
});

test("a filter keeps what matches and leaves the counts of the rest", () => {
  const c = columns(DATA, (x) => x.id === "D2" || x.task === "a");
  assert.deepEqual(c.needs.map((i) => i.id), ["D2"]);
  assert.deepEqual(c.tasks.map((t) => t.task), ["a"]);
});

test("missing parts read as empty", () => {
  const c = columns({});
  assert.deepEqual([c.needs, c.asked, c.reviews, c.fyi, c.tasks, c.blocked, c.answered, c.waiting], [[], [], [], [], [], [], [], []]);
});

test("matches: every typed word appears in the card, its tasks or its sessions", () => {
  const i = item("Decide", "D1", { tasks: ["backend"], sessions: [{ address: "vm/t4" }], group: "Merges" });
  assert.equal(matches(["d1"], i), true);
  assert.equal(matches(["backend", "t4"], i), true);
  assert.equal(matches(["merges"], i), true);
  assert.equal(matches(["iaid"], i), false);
  assert.equal(matches([], i), true);
});

// --- links in card text ------------------------------------------------------------------

const S = [{ address: "vm/t2", status: "blocked" }, { address: "box/t7", status: null }];

test("linkify: bare URLs become links named as people name them; markdown links and autolinks stay", () => {
  assert.equal(linkify("see https://x.io/a/1, then [brief](https://c.ai/b) or <https://y.io>", []),
    "see [x.io/…/1](https://x.io/a/1), then [brief](https://c.ai/b) or <https://y.io>");
  assert.equal(linkify("(https://x.io/a)", []), "([x.io/…/a](https://x.io/a))");
  assert.equal(linkify("job fixed https://git.example.com/g/app/-/jobs/4506831", []),
    "job fixed [app job 4506831](https://git.example.com/g/app/-/jobs/4506831)");
});

test("linkify: session addresses the card names become session: links, in code or not", () => {
  assert.equal(linkify("**`vm/t2`** asks; box/t7 is gone", S),
    "**[vm/t2](session:vm/t2)** asks; [box/t7](session:box/t7) is gone");
});

test("linkify: a bare tN only when exactly one listed session ends with it", () => {
  assert.equal(linkify("answer in t2", S), "answer in [t2](session:vm/t2)");
  assert.equal(linkify("answer in t2", [...S, { address: "other/t2" }]), "answer in t2");
  assert.equal(linkify("t22 and xt2 and t2b", S), "t22 and xt2 and t2b");
});

test("linkify: another name for a listed session's machine (host alias) links when its tN is unique", () => {
  assert.equal(linkify("`host-alias/t2` asks", S), "[host-alias/t2](session:vm/t2) asks");
  assert.equal(linkify("other/t9 too", S), "other/t9 too");
});

test("linkify: never inside a link's text or URL", () => {
  assert.equal(linkify("[vm/t2 log](https://x.io/vm/t2)", S), "[vm/t2 log](https://x.io/vm/t2)");
});

test("cutMarkdown: short text whole; long text cut on visible length, never inside a link or code", () => {
  assert.deepEqual(cutMarkdown("short", 10), { text: "short", cut: false });
  const long = "aaaa [the brief](https://very.long/url/that/does/not/count) bbbb `code here` cccc";
  assert.deepEqual(cutMarkdown(long, 8), { text: "aaaa [the brief](https://very.long/url/that/does/not/count)…", cut: true });
  assert.deepEqual(cutMarkdown(long, 22), { text: "aaaa [the brief](https://very.long/url/that/does/not/count) bbbb `code here`…", cut: true });
  assert.equal(cutMarkdown(long, 999).cut, false);
});

// --- task filter ---------------------------------------------------------------------------

const TD = {
  sections: [{ column: "Decide", items: [item("Decide", "D1", { tasks: ["b", "a"] }), item("Decide", "D2")] }],
  tasks: [{ task: "a", column: "Active", sessions: [] }, { task: "c", column: "Closed", sessions: [] }],
  batches: [{ sent: "s", status: "waiting", entries: [], tasks: ["a"] }],
  blocked: [{ address: "vm/t1", task: "b" }],
};

test("taskOptions: every task once, sorted, counting its cards in Needs you + Reviews; then none, then all", () => {
  // D1 (a, b) and D2 (no task) are in Needs you; tasks, batches and blocked sessions count 0.
  assert.deepEqual(taskOptions(TD), { tasks: [["a", 1], ["b", 1], ["c", 0]], none: 1, all: 2 });
  const more = { ...TD, sections: [...TD.sections,
    { column: "On review", items: [item("On review", "R1", { tasks: ["c"] }), item("On review", "R2", { tasks: ["c"], question: "waiting" })] },
    { column: "FYI", items: [item("FYI", "F1", { tasks: ["a"] })] },
    { column: "Urgent", items: [item("Urgent", "U1", { tasks: ["b"], question: "answered" })] }] };
  // R1 and U1 (answered: yours to read) count; R2 (asked: In progress) and F1 (FYI) don't, but their tasks are listed.
  assert.deepEqual(taskOptions(more), { tasks: [["a", 1], ["b", 2], ["c", 1]], none: 1, all: 4 });
  assert.deepEqual(taskOptions({}), { tasks: [], none: 0, all: 0 });
});

test("keepTask: null keeps all, NO_TASK keeps cards without a task, a name keeps its cards", () => {
  const d1 = TD.sections[0].items[0], d2 = TD.sections[0].items[1];
  assert.equal(keepTask(null, d2), true);
  assert.equal(keepTask("a", d1), true);
  assert.equal(keepTask("c", d1), false);
  assert.equal(keepTask(NO_TASK, d2), true);
  assert.equal(keepTask(NO_TASK, d1), false);
  assert.equal(keepTask("a", TD.tasks[0]), true);      // a task card is its own task
  assert.equal(keepTask("a", TD.batches[0]), true);    // a batch by its tasks
  assert.equal(keepTask("b", TD.blocked[0]), true);    // a blocked session by its task
});

// --- the drafts dialog -----------------------------------------------------------------------

test("draftGroups: notes grouped by card in first-seen order, titled by id or name or key", () => {
  const draft = [
    { nid: "1", qkey: "Decide|D1", id: "D1", column: "Decide", group: "Perf", excerpt: "Cache: A or B", text: "B", at: "10:00" },
    { nid: "2", qkey: "followup|s1|R1", name: "R1", where: "On review", text: "and?", at: "10:01" },
    { nid: "3", qkey: "Decide|D1", id: "D1", column: "Decide", text: "soon", at: "10:02" },
    { nid: "4", qkey: "FYI|https://x.io/1", id: null, key: "https://x.io/1", column: "FYI", text: "ok", at: "10:03" },
  ];
  assert.deepEqual(draftGroups(draft).map((g) => [g.qkey, g.title, g.where, g.excerpt, g.notes.map((n) => n.nid)]), [
    ["Decide|D1", "D1", "Decide · Perf", "Cache: A or B", ["1", "3"]],
    ["followup|s1|R1", "R1", "On review", "", ["2"]],
    ["FYI|https://x.io/1", "https://x.io/1", "FYI", "", ["4"]],
  ]);
  assert.deepEqual(draftGroups(undefined), []);
});

// --- readable titles ---------------------------------------------------------------------------

test("shortTitle: MRs, PRs, issues, jobs, pipelines and Jira keys by their usual short names", () => {
  assert.equal(shortTitle("https://git.example.com/group/sub/app/-/merge_requests/183"), "app!183");
  assert.equal(shortTitle("https://git.example.com/group/app/-/merge_requests/183/diffs"), "app!183");
  assert.equal(shortTitle("https://github.com/someone/tool/pull/12"), "tool#12");
  assert.equal(shortTitle("https://github.com/someone/tool/issues/7"), "tool#7");
  assert.equal(shortTitle("https://git.example.com/group/app/-/issues/9"), "app#9");
  assert.equal(shortTitle("https://git.example.com/group/app/-/jobs/4506831"), "app job 4506831");
  assert.equal(shortTitle("https://git.example.com/group/app/-/pipelines/77"), "app pipeline 77");
  assert.equal(shortTitle("https://tracker.example.net/browse/ABC-123"), "ABC-123");
});

test("shortTitle: other links become host + last part; plain names stay", () => {
  assert.equal(shortTitle("https://claude.ai/artifact/2DjtR8aSpVN2uY8DLuZVvV"), "claude.ai/…/2DjtR8aSpVN2uY8DLuZVvV");
  assert.equal(shortTitle("https://example.com/"), "example.com");
  assert.equal(shortTitle("R3"), "R3");
  assert.equal(shortTitle(null), "");
});

test("knownSessions: every session the board names, once (cards, tasks, blocked, manager)", () => {
  const d = {
    sections: [{ items: [{ sessions: [{ address: "vm/t2", status: "blocked" }, { address: "vm/t3", status: null }] }] }],
    tasks: [{ sessions: [{ address: "vm/t2", status: "blocked" }] }],
    blocked: [{ address: "box/t9", task: "a" }],
    manager: { address: "box/t1", status: "idle" },
  };
  assert.deepEqual(knownSessions(d).map((s) => s.address), ["vm/t2", "vm/t3", "box/t9", "box/t1"]);
  assert.deepEqual(knownSessions({}), []);
});

// --- Ask on tasks and blocked sessions -------------------------------------------------------

test("Ask keys: task|<name> and session|<address>; a task's own key wins", () => {
  assert.equal(taskKey({ task: "infra" }), "task|infra");
  assert.equal(taskKey({ task: "infra", key: "custom-key" }), "custom-key");
  assert.equal(sessionKey({ address: "vm/t4", task: "a" }), "session|vm/t4");
});

test("notesFor: the drafts saved under one key", () => {
  const draft = [{ nid: "1", qkey: "task|infra" }, { nid: "2", qkey: "Decide|D1" }, { nid: "3", qkey: "task|infra" }];
  assert.deepEqual(notesFor(draft, "task|infra").map((n) => n.nid), ["1", "3"]);
  assert.deepEqual(notesFor(undefined, "x"), []);
});

test("matches: a blocked session is found by its tab title, its question and its harness state", () => {
  const b = { address: "vm/t2", task: "sec", title: "scanner update", question: "Proceed on Jenkins evidence?", harness: { state: "waiting-ci", next: "watcher polling" } };
  assert.equal(matches(["jenkins"], b), true);
  assert.equal(matches(["scanner"], b), true);
  assert.equal(matches(["waiting-ci"], b), true);
  assert.equal(matches(["polling"], b), true);
  assert.equal(matches(["nothing"], b), false);
});

// --- the whole thread of a question, for the reader ------------------------------------------------

const QB = [
  { sent: "2026-01-05 09:00 UTC", status: "accepted", entries: [{ name: "R1", where: "On review", quote: "Review login", questions: ["[2026-01-05 09:00] reachable?"], answers: [{ head: "Answer [09:30]", body: "No." }] }] },
  { sent: "2026-01-06 10:00 UTC", status: "answered", entries: [
    { name: "R1", where: "On review", quote: "follow-up to batch 2026-01-05 09:00 UTC", questions: ["[2026-01-06 10:00] and the API?"], answers: [{ head: "Answer [10:30]", body: "Same." }] },
    { name: "D2", where: "Decide", quote: "x", questions: ["q"], answers: [] }] },
];

test("threadOf: every entry about one name, oldest batch first, with its batch's time and status", () => {
  assert.deepEqual(threadOf(QB, "R1").map((e) => [e.sent, e.status, e.questions[0]]), [
    ["2026-01-05 09:00 UTC", "accepted", "[2026-01-05 09:00] reachable?"],
    ["2026-01-06 10:00 UTC", "answered", "[2026-01-06 10:00] and the API?"],
  ]);
  assert.deepEqual(threadOf(QB, "nope"), []);
  assert.deepEqual(threadOf(undefined, "R1"), []);
});

test("threadMarkdown: what it is about, then the batches newest first, each newest message first", () => {
  const md = threadMarkdown("R1", threadOf(QB, "R1"), (x) => x);
  assert.equal(md, [
    "**Asked from On review**",
    "",
    "> Review login",
    "",
    "### Batch 2026-01-06 10:00 UTC · answered",
    "",
    "**Answer [10:30]**",
    "",
    "Same.",
    "",
    "**❓ [2026-01-06 10:00]** and the API?",
    "",
    "### Batch 2026-01-05 09:00 UTC · accepted",
    "",
    "**Answer [09:30]**",
    "",
    "No.",
    "",
    "**❓ [2026-01-05 09:00]** reachable?",
  ].join("\n"));
});

test("threadMarkdown: questions and answers of one batch are one timeline by their stamps, newest first", () => {
  const e = { sent: "RL-3 @ 2026-11-24 11:00 UTC", status: "answered", where: "release", questions: [
    "**2026-11-24 10:00 UTC** first?", "**2026-11-24 11:00 UTC** second?"],
  answers: [{ head: "2026-11-24 10:30 UTC", body: "one" }, { head: "2026-11-24 11:30 UTC", body: "two" }] };
  const md = threadMarkdown("RL-3", [e], (x) => x);
  const order = ["two", "second?", "one", "first?"].map((x) => md.indexOf(x));
  assert.ok(order.every((n) => n >= 0), md);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), md);
});

test("threadMarkdown: texts go through the formatter; a follow-up's own quote isn't repeated", () => {
  const md = threadMarkdown("R1", threadOf(QB, "R1"), (x) => x.toUpperCase());
  assert.match(md, /> REVIEW LOGIN/);
  assert.match(md, /SAME\./);
  assert.doesNotMatch(md, /follow-up to batch/i);
});

test("entryPreview: the newest answer when there is one, else the newest question, stamp dropped", () => {
  const q = { questions: ["[2026-01-05 09:00] reachable?", "[2026-01-05 10:00] and now?"], answers: [] };
  assert.equal(entryPreview(q), "❓ and now?");
  const a = { ...q, answers: [{ head: "Answer [09:30]", body: "No." }, { head: "Answer [10:30]", body: "Yes, **now**." }] };
  assert.equal(entryPreview(a), "**Answer [10:30]:** Yes, **now**.");
  assert.equal(entryPreview({ questions: [], answers: [] }), "");
  assert.equal(entryPreview({ questions: ["plain"], answers: [] }), "❓ plain");
});

// --- render cost --------------------------------------------------------------------------------

test("memo: computes once per key, then returns the same result; forgets the oldest past its size", () => {
  let calls = 0;
  const f = memo((a, b) => { calls++; return `${a}+${b}`; }, 2);
  assert.equal(f("x", "1"), "x+1");
  assert.equal(f("x", "1"), "x+1");
  assert.equal(calls, 1);
  f("y", "1"); f("z", "1"); // x drops out (size 2)
  f("x", "1");
  assert.equal(calls, 4);
});

// --- titles and cut-off text -------------------------------------------------------------------

test("cardTitle: the id, else the first bold or link text, else the group, else the column", () => {
  assert.equal(cardTitle({ id: "D1", text: "**D1** x", column: "Decide" }), "D1");
  assert.equal(cardTitle({ id: null, text: "**[ER-3 report](https://c.ai/a)** · **from `vm/t19`**: x", column: "On review" }), "ER-3 report");
  assert.equal(cardTitle({ id: null, text: "**Needs a rebase** now", column: "Urgent" }), "Needs a rebase");
  assert.equal(cardTitle({ id: null, text: "see [app!1](https://x.io/1) soon", column: "FYI" }), "app!1");
  assert.equal(cardTitle({ id: null, group: "Merges", text: "plain words", column: "Decide" }), "Merges");
  assert.equal(cardTitle({ id: null, text: "plain words", column: "FYI" }), "FYI");
});

test("entryTitle: a URL name reads as the text the quote links it with, else as shortTitle", () => {
  const url = "https://c.ai/artifact/1osuAX";
  assert.equal(entryTitle({ name: url, quote: `[on review] **[ER-1 report](${url})** · from` }), "ER-1 report");
  assert.equal(entryTitle({ name: "https://git.example.com/g/app/-/merge_requests/5", quote: "x" }), "app!5");
  assert.equal(entryTitle({ name: "R3", quote: "x" }), "R3");
});

test("repairCut: a link cut off in the middle shows its text and …; whole links stay", () => {
  assert.equal(repairCut("triage of [imunify MRs](https://git.example.com/g…"), "triage of imunify MRs…");
  assert.equal(repairCut("see [half text"), "see half text");
  assert.equal(repairCut("ok [a](https://x.io) done"), "ok [a](https://x.io) done");
  assert.equal(repairCut("code `not closed"), "code not closed");
  assert.equal(repairCut(""), "");
});

// --- refresh ---------------------------------------------------------------------------

test("the timed refresh waits while you type an answer or read the reader", () => {
  const s = { config: { every: 120 }, loading: false, edit: null, reader: null, loadedAt: 0 };
  const now = 121_000;
  assert.equal(dueRefresh(s, now), true);
  assert.equal(dueRefresh({ ...s, loadedAt: 10_000 }, now), false, "not yet `every` seconds");
  assert.equal(dueRefresh({ ...s, config: null }, now), false, "no config");
  assert.equal(dueRefresh({ ...s, loading: true }, now), false, "already loading");
  assert.equal(dueRefresh({ ...s, edit: { key: "k" } }, now), false, "typing an answer");
  // A re-render under the reader sent its scroll back to the top.
  assert.equal(dueRefresh({ ...s, reader: { title: "t", md: "long" } }, now), false, "reading");
  assert.equal(dueRefresh({ ...s, message: { task: null } }, now), false, "writing to the manager");
});

// --- Esc -------------------------------------------------------------------------------

test("Esc closes the innermost thing first, the board last", () => {
  const none = { reader: null, taskMenu: false, showDrafts: false, draftEdit: null, edit: null, query: "" };
  assert.equal(escapeStep(none), "close");
  assert.equal(escapeStep({ ...none, query: "x" }), "query");
  assert.equal(escapeStep({ ...none, query: "x", edit: { key: "k" } }), "edit");
  assert.equal(escapeStep({ ...none, edit: { key: "k" }, showDrafts: true }), "drafts");
  assert.equal(escapeStep({ ...none, showDrafts: true, draftEdit: "n1" }), "draftEdit");
  assert.equal(escapeStep({ ...none, showDrafts: true, taskMenu: true }), "taskMenu");
  // The reader sits over everything, the Drafts dialog included.
  assert.equal(escapeStep({ ...none, reader: { md: "x" }, showDrafts: true, edit: { key: "k" }, query: "x" }), "reader");
  // The Message dialog sits over the board, under the reader.
  assert.equal(escapeStep({ ...none, message: { task: "x" }, taskMenu: true, edit: { key: "k" } }), "message");
  assert.equal(escapeStep({ ...none, message: { task: "x" }, reader: { md: "x" } }), "reader");
  // An answer box opened in the reader closes before the reader; one on a card behind it doesn't.
  assert.equal(escapeStep({ ...none, reader: { md: "x" }, edit: { key: "k", inReader: true } }), "edit");
  assert.equal(escapeStep({ ...none, reader: { md: "x" }, edit: { key: "k" } }), "reader");
});

// --- the Message button -------------------------------------------------------------------

test("a message to the manager says which task it is for", () => {
  assert.equal(messageText("release", "  hold the tag \n"), "for release: hold the tag");
  assert.equal(messageText(null, "hello"), "", "no task: nothing to send (harness 04e3437: a Message must name a task)");
  assert.equal(messageText("release", "   "), "", "nothing to send");
});

test("the Message dialog starts on the task the board shows", () => {
  assert.equal(messageTask("release"), "release");
  assert.equal(messageTask(null), null, "All tasks");
  assert.equal(messageTask(NO_TASK), null, "No task");
});

// --- ACK -------------------------------------------------------------------------------------

const answeredBatch = (sent, answers) => ({ sent, status: "answered", entries: [{ name: "R1", answers: Array.from({ length: answers }, (_, i) => ({ head: `a${i}`, body: "x" })) }] });

test("an ACKed answer hides behind ACKs; a new answer brings it back", () => {
  const b1 = answeredBatch("s1", 1), b2 = answeredBatch("s2", 2);
  const acks = [ackKey(b1)];
  assert.deepEqual(splitAcks([b1, b2], acks), { open: [b2], acked: [b1] });
  const later = answeredBatch("s1", 2); // the manager answered again
  assert.deepEqual(splitAcks([later, b2], acks), { open: [later, b2], acked: [] });
  assert.deepEqual(splitAcks([b1], []), { open: [b1], acked: [] });
  assert.deepEqual(splitAcks([b1], null), { open: [b1], acked: [] }, "nothing stored yet");
});

test("stored ACKs keep only batches still on the board", () => {
  const b1 = answeredBatch("s1", 1);
  assert.deepEqual(keepAcks([ackKey(b1), "gone|1", ackKey(answeredBatch("s1", 3))], [b1]), [ackKey(b1)]);
  assert.deepEqual(keepAcks("nope", [b1]), [], "a stored value it can't read");
});

test("a task card is named by its subtask id when it has one, else by its task", () => {
  assert.equal(taskLabel({ task: "release", id: "RL-3" }), "RL-3");
  assert.equal(taskLabel({ task: "infra" }), "infra");
});

test("menuHeight: the rows' own height, up to the cap; the rest scrolls", () => {
  assert.equal(menuHeight(3), 3 * 26 + 2 * 1 + 8 + 2, "3 rows of 26, 2 gaps, padding and border");
  assert.equal(menuHeight(1), 26 + 10);
  assert.equal(menuHeight(40), 480, "many tasks: capped, scrolls");
  assert.equal(menuHeight(40, 300), 300);
});

// --- Blocked column ----------------------------------------------------------------------

test("blocked subtasks are their own column, oldest block first, and leave In progress", () => {
  const data = { tasks: [
    { id: "CS-1", column: "Active" },
    { id: "CS-2", column: "Blocked", block: { reason: "CIS team", since: "2026-11-24 14:40 UTC", by: "user" } },
    { id: "CS-3", column: "Blocked", block: { reason: "CLBS build", since: "2026-11-24 10:00 UTC", by: "agent" } },
  ] };
  const c = columns(data);
  assert.deepEqual(c.parked.map((x) => x.id), ["CS-3", "CS-2"]);
  assert.deepEqual(c.tasks.map((x) => x.id), ["CS-1"]);
  assert.deepEqual(columns(data, (x) => x.id === "CS-2").parked.map((x) => x.id), ["CS-2"], "the filter applies");
  assert.deepEqual(columns({}).parked, []);
});

test("done and closed subtasks are a Closed list, newest first, out of In progress", () => {
  const data = { tasks: [
    { id: "CS-1", column: "Active" },
    { id: "CS-2", column: "Closed", state: "done", updated: "2026-11-24 10:00 UTC" },
    { id: "INF-4", column: "Closed", state: "closed", updated: "2026-11-30 12:00 UTC" },
  ] };
  const c = columns(data);
  assert.deepEqual(c.closed.map((x) => x.id), ["INF-4", "CS-2"]);
  assert.deepEqual(c.tasks.map((x) => x.id), ["CS-1"]);
  assert.deepEqual(columns(data, (x) => x.id === "CS-2").closed.map((x) => x.id), ["CS-2"], "the filter applies");
  assert.deepEqual(columns({}).closed, []);
});

test("OK closes a subtask with your reason; nothing without one; Esc closes its box", () => {
  // CS-29: only inbox/<task>@<ID>@done.txt closes a subtask, written by `close ID REASON`
  assert.deepEqual(closeArgs("CS-29", "  20 servers picked \n"), ["close", "CS-29", "20 servers picked"]);
  assert.equal(closeArgs("CS-29", "   "), null);
  assert.equal(closeArgs("CS-29", undefined), null);
  const none = { reader: null, message: null, taskMenu: false, showDrafts: false, draftEdit: null, edit: null, blockFor: null, okConfirm: null, query: "" };
  assert.equal(escapeStep({ ...none, okFor: "CS-29", query: "x" }), "okReason");
  assert.equal(escapeStep({ ...none, okFor: "CS-29", edit: { key: "k" } }), "edit");
});

test("Block sends what it waits for; Unblock sends the ID alone", () => {
  assert.deepEqual(blockArgs("CS-5", "  CLBS build  "), ["block", "CS-5", "CLBS build"]);
  assert.equal(blockArgs("CS-5", "   "), null, "a block needs a reason");
  assert.deepEqual(blockArgs("CS-5", null), ["unblock", "CS-5"]);
});

test("a Blocked card says what it waits for, who blocked it, and what is pending", () => {
  assert.equal(blockLine({ reason: "CIS team", by: "user" }), "waits for: CIS team");
  assert.equal(blockLine({ reason: "CLBS build", by: "agent" }), "waits for: CLBS build (its agent blocked it)");
  assert.equal(blockLine({ reason: "x", by: "user", pending: "block" }), "waits for: x · block sent, the manager applies it");
  assert.equal(blockLine({ reason: "x", by: "user", pending: "unblock" }), "waits for: x · unblock sent, the manager applies it");
  assert.equal(blockLine({ reason: "", by: "agent" }), "waits for: (not said) (its agent blocked it)");
});

test("Details: which names are subtask IDs, result links, and the reader's text", () => {
  assert.equal(subtaskId("CS-17"), "CS-17");
  assert.equal(subtaskId("ER-1/!88"), "ER-1/!88");
  for (const x of ["cloud-scan (new)", "https://x/y", "", null, undefined, "CS-1; rm"]) assert.equal(subtaskId(x), null, String(x));
  assert.equal(resultIndex("result:1"), 1);
  for (const x of ["result:", "result:x", "session:ai-ws/t1", "https://x"]) assert.equal(resultIndex(x), null, x);
  // the agent's address becomes a session link; the rest stays markdown
  const md = detailMarkdown({ md: "- **Agent:** `ai-ws/t1j`\n- see https://x/y\n", sessions: ["ai-ws/t1j"] });
  assert.match(md, /\[ai-ws\/t1j\]\(session:ai-ws\/t1j\)/);
  assert.match(md, /\(https:\/\/x\/y\)/);
  assert.equal(detailMarkdown({ ok: false, error: "unknown subtask CS-9" }), "**Could not read it:** unknown subtask CS-9");
});

test("a folded section (FYI, ACKs) unrolls while a search matches cards in it", () => {
  assert.deepEqual(folded("FYI", false, false, 3), { show: false, label: "FYI (3)", locked: false });
  assert.deepEqual(folded("FYI", true, false, 3), { show: true, label: "Hide FYI (3)", locked: false });
  // searching: its matches show, whatever the toggle says, and the toggle can't hide them
  assert.deepEqual(folded("FYI", false, true, 1), { show: true, label: "FYI (1): matches your search", locked: true });
  assert.deepEqual(folded("FYI", true, true, 1), { show: true, label: "FYI (1): matches your search", locked: true });
  // a search with no match in it: nothing to unroll
  assert.deepEqual(folded("FYI", false, true, 0), { show: false, label: "FYI (0)", locked: false });
});

test("search ignores case, whoever lowercases the words", () => {
  const card = { id: "INF-4", text: "Runner #807 Capacity", tasks: ["infra"] };
  for (const w of [["inf-4"], ["INF-4"], ["Inf-4"], ["CAPACITY"], ["runner", "#807"]]) assert.equal(matches(w, card), true, w.join(" "));
  assert.equal(matches(["INF-5"], card), false);
});

test("OK takes two presses: the first asks, the second sends; another OK or Cancel starts over", () => {
  assert.deepEqual(okPress(null, "B1"), { confirm: "B1", run: false });
  assert.deepEqual(okPress("B1", "B1"), { confirm: null, run: true });
  assert.deepEqual(okPress("B2", "B1"), { confirm: "B1", run: false }, "a pending OK for another answer doesn't count");
});

test("Send runs only with something to send", () => {
  assert.deepEqual(sendArgs("On review|INF-4", "  how many VMs?  ", false), ["answer", "On review|INF-4", "how many VMs?"]);
  assert.deepEqual(sendArgs("On review|INF-4", "   ", true), ["answer", "On review|INF-4"], "the saved drafts go");
  assert.equal(sendArgs("On review|INF-4", "  ", false), null, "nothing typed, no drafts: nothing to send");
});

test("Esc closes an open Block box or a pending OK before the board", () => {
  assert.equal(escapeStep({ blockFor: "CS-5" }), "block");
  assert.equal(escapeStep({ okConfirm: "B1" }), "ok");
  assert.equal(escapeStep({ okConfirm: "B1", query: "x" }), "ok");
  assert.equal(escapeStep({ edit: { key: "k" }, blockFor: "CS-5" }), "edit");
});

// --- the Harness (stats) view ------------------------------------------------------------------

test("stats: a row per task with counts and IDs, open work first, then a total", () => {
  const z = { human: [], review: [], progress: [], blocked: [], closed: [] };
  const data = { stats: [
    { ...z, task: "arch", closed: ["AR-1", "AR-2"] },
    { ...z, task: "cloud-scan", human: ["CS-1"], review: ["CS-2", "CS-3"], closed: ["CS-9"] },
    { ...z, task: "security", progress: ["SEC-1"], blocked: ["SEC-2"] },
  ] };
  const s = statsTable(data);
  assert.deepEqual(s.rows.map((r) => r.task), ["cloud-scan", "security", "arch"]);
  assert.deepEqual(s.rows[0].n, { human: 1, review: 2, progress: 0, blocked: 0, closed: 1 });
  assert.deepEqual(s.rows[0].ids.review, ["CS-2", "CS-3"]);
  assert.equal(s.rows[0].open, 3);
  assert.deepEqual(s.total, { human: 1, review: 2, progress: 1, blocked: 1, closed: 3 });
  assert.deepEqual(STAT_COLUMNS.map((c) => c.key), ["human", "review", "progress", "blocked", "closed"]);
});

test("stats: no data or an old board without stats is an empty table", () => {
  for (const d of [null, {}, { stats: [] }]) assert.deepEqual(statsTable(d), { rows: [], total: { human: 0, review: 0, progress: 0, blocked: 0, closed: 0 } });
});

test("Esc closes the Harness view before the board", () => {
  assert.equal(escapeStep({ showStats: true }), "stats");
  assert.equal(escapeStep({ showStats: true, reader: true }), "reader");
});

// --- errors you can copy -------------------------------------------------------------------------

test("an error toast says it copies and clicking it sends copy-error to this mod", () => {
  const n = errorToast("hboard: usage\n  block ID REASON");
  assert.equal(n.level, "error");
  assert.equal(n.title, "Harness: click to copy the error");
  assert.equal(n.body, "hboard: usage\n  block ID REASON");
  assert.deepEqual(n.action, { name: "harness-overview.copy-error" });
  assert.equal(errorToast("").body, "failed");
  assert.equal(errorToast(undefined).body, "failed");
});

// --- where the board lives: dialog, floating window, docked tab ------------------------------------

test("the board knows where it lives: the ⌘⇧H dialog or the Harness board tab of agent-deck", () => {
  assert.equal(boardMode({ overlay: "o1" }), "dialog");
  assert.equal(boardMode({}), "docked");
  assert.equal(boardMode({ reader: true }), "reader"); // the Details tab
  assert.equal(boardMode(undefined), "docked");
});

// --- open: dialog or docked (config.json "open") ---------------------------------------------------

test("withOpen saves the choice and keeps the rest of config.json", () => {
  const text = '{ "command": "python3 ~/h/hboard.py", "every": 120 }';
  assert.deepEqual(JSON.parse(withOpen(text, "docked")), { command: "python3 ~/h/hboard.py", every: 120, open: "docked" });
  assert.equal(JSON.parse(withOpen(withOpen(text, "docked"), "dialog")).open, "dialog");
  assert.equal(withOpen("{nope", "docked"), null);
});

test("openPlan: one layout (agent-deck holds the tab): Dock and Undock switch tabs, not layouts", () => {
  const cfg = { open: "docked", dockedLayout: "agent-deck", layout: "agent-deck" };
  const tab = (child) => ["layout.select", { stack: DOCK.stack, child }];
  assert.deepEqual(openPlan(cfg, "dialog", "agent-deck", "start"), { run: [tab(DOCK.child)], close: true });
  assert.deepEqual(openPlan(cfg, "dialog", "agent-deck", "dock"), { run: [tab(DOCK.child)], close: true, save: "docked" });
  assert.deepEqual(openPlan(cfg, "docked", "agent-deck", "undock"),
    { run: [tab(DOCK.main), ["mod.open", { name: "harness-overview" }]], close: false, save: "dialog" });
});

test("openPlan: two layouts (docked_layout set to another one): Dock and Undock switch layouts", () => {
  const cfg = { open: "docked", dockedLayout: "my-docked", layout: "agent-deck" };
  const tab = ["layout.select", { stack: DOCK.stack, child: DOCK.child }];
  // ⌘⇧H with "docked": go to the tab, close the dialog
  assert.deepEqual(openPlan(cfg, "dialog", "agent-deck", "start"),
    { run: [["layout.switch", { name: "my-docked" }], tab], close: true });
  assert.deepEqual(openPlan(cfg, "dialog", "my-docked", "start"), { run: [tab], close: true });
  // with "dialog" (or already docked as a tab) nothing happens
  assert.deepEqual(openPlan({ ...cfg, open: "dialog" }, "dialog", "agent-deck", "start"), { run: [], close: false });
  assert.deepEqual(openPlan(cfg, "docked", "my-docked", "start"), { run: [], close: false });
  // Dock (in the dialog) and Undock (in the tab)
  assert.deepEqual(openPlan(cfg, "dialog", "agent-deck", "dock"), { run: [["layout.switch", { name: "my-docked" }], tab], close: true, save: "docked" });
  assert.deepEqual(openPlan(cfg, "docked", "my-docked", "undock"),
    { run: [["layout.switch", { name: "agent-deck" }], ["mod.open", { name: "harness-overview" }]], close: false, save: "dialog" });
});

// --- a card's preview: link only what it shows -------------------------------------------------------

test("preview links and cuts only the head of a long text, the same as linking it all", () => {
  const sessions = [{ address: "ai-ws/t6" }];
  const url = "https://gitlab.corp.cloudlinux.com/defence360/rustbolit/-/merge_requests/1105";
  const long = `**2026-12-07 10:20 UTC · decision**\n\n[CS-21] from ai-ws/t6: ${url} rebased; t6 waits ` + "word ".repeat(6000);
  const whole = cutMarkdown(linkify(long, sessions), 140);
  assert.deepEqual(preview(long, sessions, 140), whole);
  assert.equal(preview(long, sessions, 140).cut, true);
  // an excerpt cut inside a link is repaired in the head (repairCut runs there, not on the whole text)
  assert.equal(preview("see [the plan](https://x/pl", sessions, 140).text, "see the plan…");
  // short texts are linked whole and not cut
  assert.deepEqual(preview(`see ${url}`, sessions, 140), { text: linkify(`see ${url}`, sessions), cut: false });
  // the head never ends inside a bare URL
  const edge = "x".repeat(1495) + " " + url + " tail";
  assert.ok(!preview(edge, sessions, 5000).text.includes("](https://gitlab.corp.cloudlinux.com/defence360/rustbolit/-/merge_req)"));
  assert.equal(preview(edge, sessions, 5000).cut, true);
});

test("capped: a column renders its first CAP cards until you ask for all", () => {
  const list = Array.from({ length: 40 }, (_, i) => i);
  assert.deepEqual(capped(list, false), { shown: list.slice(0, CAP), hidden: 40 - CAP });
  assert.deepEqual(capped(list, true), { shown: list, hidden: 0 });
  assert.deepEqual(capped([1, 2], false), { shown: [1, 2], hidden: 0 });
  assert.ok(CAP >= 10 && CAP <= 20);
});

// --- a text or Details docked as its own tab ---------------------------------------------------------

test("dockedText: Details by subtask (re-read in the tab), any other text as it is", () => {
  assert.deepEqual(dockedText({ title: "CS-29 · details", md: "big…", sid: "CS-29", results: [{ md: "x".repeat(1e6) }] }),
    { sid: "CS-29", title: "CS-29 · details" });
  assert.deepEqual(dockedText({ title: "CS-29-poc-servers.md", md: "# servers", results: [] }), { title: "CS-29-poc-servers.md", md: "# servers" });
  assert.equal(dockedText(null), null);
});

test("hasNode: Dock shows only where the layout has the Details tab", () => {
  const tree = { id: "root", children: [{ id: "work", children: [{ id: READER.stack, children: [{ id: "main" }, { id: READER.child }] }] }] };
  assert.equal(hasNode(tree, READER.child), true);
  assert.equal(hasNode(tree, "nope"), false);
  assert.equal(hasNode(null, READER.child), false);
});

test("takeUndock: a board copy takes an undocked text once, and only while it is new", () => {
  const now = 1_000_000;
  const v = { undock: { at: now - 1000, title: "t", md: "m" } };
  assert.deepEqual(takeUndock(v, null, now), v.undock);
  assert.equal(takeUndock(v, now - 1000, now), null);        // this copy took it already
  assert.equal(takeUndock(v, null, now + 60_000), null);      // stale: a copy started later doesn't pop it up
  assert.equal(takeUndock({ docked: { sid: "CS-1" } }, null, now), null);
  assert.equal(takeUndock(undefined, null, now), null);
});

test("linkMenu: a web link opens the link-actions menu at the pointer, as a ⌘-clicked terminal link does", () => {
  assert.deepEqual(linkMenu("https://example.com/?a"), {
    mod: "link-actions", kind: "popup", at: "pointer", width: 320, height: 150,
    props: { view: "menu", link: { kind: "url", raw: "https://example.com/?a", url: "https://example.com/?a" },
      source: { terminal: null, machine: null, cwd: null, pane: null, tab: null, space: null } },
  });
});

test("detailActs: Details asks its subtask's agent through the subtask's key", () => {
  assert.deepEqual(detailActs("INF-7"), { ask: { key: "subtask|INF-7", label: "Question", title: "INF-7" } });
});

test("linkPress: a web link asks only on a ⌘-click (Ctrl-click off macOS), judged by the release just seen", () => {
  const cmd = { platform: true, control: false }, ctrl = { platform: false, control: true }, none = { platform: false, control: false };
  assert.equal(linkPress({ modifiers: cmd, at: 1000 }, 1200, true), true);
  assert.equal(linkPress({ modifiers: none, at: 1000 }, 1200, true), false);
  assert.equal(linkPress({ modifiers: ctrl, at: 1000 }, 1200, true), false);
  assert.equal(linkPress({ modifiers: ctrl, at: 1000 }, 1200, false), true);
  assert.equal(linkPress({ modifiers: cmd, at: 1000 }, 1200, false), false);
  assert.equal(linkPress({ modifiers: cmd, at: 1000 }, 4000, true), false, "an old release");
  assert.equal(linkPress(null, 1200, true), false, "no release seen");
});

// --- Details: parts and their short links (CS-16's Details run to ~500 lines) ---------------

const DETAIL = [
  "# CS-16 · read discussion",
  "",
  "- **State:** on-review",
  "",
  "## Report: CS-16-fn-sources.md",
  "",
  "# [CS-16] Where false negatives land",
  "",
  "## TL;DR",
  "",
  "```",
  "## not a heading",
  "```",
  "",
  "## Messages (newest first)",
  "",
  "**2026-12-22 09:45 UTC · answer**",
  "",
  "it is done",
  "",
  "---",
  "",
  "**2026-12-22 09:42 UTC · you**",
  "",
  "is it done?",
  "",
  "## History",
  "",
  "- [2026-11-27 16:01 UTC] created",
  "",
  "## Results",
  "",
  "- [CS-16-fn-sources.md](result:0)",
].join("\n");

test("Details split into parts: the head, each report, each message, history, results", () => {
  const parts = readerParts(DETAIL);
  assert.deepEqual(parts.map((p) => [p.label, p.group]), [
    ["Top", "section"],
    ["Report: CS-16-fn-sources.md", "section"],
    ["Messages", "section"],
    ["12-22 09:45 · answer", "message"],
    ["12-22 09:42 · you", "message"],
    ["History", "section"],
    ["Results", "section"],
  ]);
  assert.equal(parts.map((p) => p.md).join("\n\n"), DETAIL.replace(/\n\n---\n\n/, "\n\n"), "nothing lost but the separators");
  assert.ok(parts[1].md.includes("## not a heading"), "a heading in a code block stays in its part");
  assert.ok(parts[3].md.startsWith("**2026-12-22 09:45 UTC · answer**") && parts[3].md.endsWith("it is done"));
});

test("a text with no Details sections stays one part, with no short links", () => {
  assert.equal(readerParts("just a long answer\n\n## Notes\n\nx").length, 1);
  assert.equal(readerParts("").length, 1);
});
