// harness-overview: a task board from a script of yours: what needs you, reviews, tasks in progress
// and blocked sessions, questions and answers; answer a card from here (Send now, or Save draft).
// Opened with `mod.open:harness-overview` (⌘⇧H, or the board icon beside the Overview icon);
// `harness-overview.drafts` toggles its Drafts dialog, `.task <name>` / `.task` pick the task filter.
//
// The script is named in <app folder>/data/harness-overview/config.json (outside layouts/ and
// mods/, so it never travels with them):
//   { "command": "python3 ~/path/to/board.py", "every": 120 }
// optional "on": a machine to run it on. Without it the page says so and runs nothing.
// It is run as `<command> json` every `every` seconds while the page is open and after each action;
// the buttons run `answer KEY [TEXT]`, `draft add KEY TEXT`, `draft del NID`, `send`, `ok SENT`, `tell TEXT`,
// `block ID REASON`, `unblock ID` and `detail ID` (Details).
// Each prints one JSON object. The format: README.md here; a working example: example/board.py.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, TextView, Popup, ScrollHandle } from "gpui-base";
import { platform } from "process";
import { exec, run, agents, theme, props, closeOverlay, openOverlay, notify, appHome, readTextFile, writeTextFile, shared, setShared, layout, checking, nextCommand, window as win } from "herdr";
import { CONFIG_PATH, parseConfig, shellArgs, plain, columns, matches, linkify, cutMarkdown, taskOptions, keepTask, NO_TASK, draftGroups, shortTitle, knownSessions, taskKey, taskLabel, sessionKey, notesFor, threadOf, threadMarkdown, memo, cardTitle, entryTitle, repairCut, dueRefresh, escapeStep, messageText, messageTask, ackKey, splitAcks, keepAcks, entryPreview, menuHeight, MENU_ROW, blockArgs, blockLine, subtaskId, resultIndex, detailMarkdown, folded, okPress, sendArgs, closeArgs, statsTable, STAT_COLUMNS, SORTS, nextSort, errorToast, boardMode, withOpen, openPlan, preview, capped, dockedText, hasNode, takeUndock, READER, linkMenu, linkPress, detailActs, readerParts } from "./board.js";
import { formatText } from "./format.js";

const MAC = platform === "macos"; // ⌘C on macOS, Ctrl+C elsewhere
const SHORT = 140; // visible characters of a card's text before "more" (which opens the reader)
// A text's short cut, linked, kept by text and sessions: render runs on every change. Only its head is
// linked (preview); the whole text is linked when "more" opens it (fullText).
const toSessions = (addrs) => (addrs ? addrs.split("\n").map((address) => ({ address })) : []);
const shortText = memo((md, addrs) => preview(md, toSessions(addrs), SHORT));
const fullText = (md, addrs) => linkify(repairCut(md), toSessions(addrs));
const QS_WORD = { waiting: "question sent", answered: "answered", "ok-sent": "OK sent", accepted: "accepted" };
const ago = (iso) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  return !Number.isFinite(m) ? "" : m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 2880 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
};
const opener = () => {
  const p = win()?.platform;
  return p === "windows" ? ["rundll32", ["url.dll,FileProtocolHandler"]] : [p === "linux" ? "xdg-open" : "open", []];
};

export default class HarnessOverview extends View {
  init(_props, cx) {
    this.config = undefined; // undefined: not read yet; null: no board
    this.data = null;
    this.error = null;
    this.loading = false;
    this.busy = null; // the key of the action running
    this.edit = null; // {key, title, inReader}: the card whose answer box is open (inReader: in the reader, not on the card)
    this.reader = null; // {title, md, acts}: the text "more" opened; acts: its card's buttons (see readerActs)
    this.focus = cx.focus_handle(); // the page's own, so Esc reaches escape() (see render)
    this.readerScroll = ScrollHandle.new(); // the reader's text, moved by its short links (jumpTo)
    this.showFyi = false;
    this.showClosed = false;
    this.showAll = {}; // column key -> true: render all its cards, not the first CAP (capped)
    // ACKed answers (ackKey): read, nothing to send; behind the ACKs toggle. This page only.
    this.acks = [];
    try { this.acks = JSON.parse(localStorage.getItem("acks") ?? "[]"); } catch {}
    this.showAcks = false;
    this.query = "";
    // null: every task; NO_TASK: cards with none; else that task. The last pick is remembered.
    this.taskFilter = null;
    try { this.taskFilter = JSON.parse(localStorage.getItem("taskFilter") ?? "null"); } catch {}
    // The Sort button: null (the board's order), "oldest" or "newest" first in each column. This page only.
    this.sort = null;
    try { this.sort = JSON.parse(localStorage.getItem("sort") ?? "null"); } catch {}
    if (!SORTS.some((x) => x.key === this.sort)) this.sort = null;
    this.taskMenu = false;
    this.showDrafts = false; // the Drafts dialog
    this.showStats = false; // the Harness view: subtasks per task
    this.statsOpen = null; // {task, key}: the cell whose IDs show
    this.draftEdit = null; // the nid of the draft being edited there
    this.draftText = TextareaState.new({ rows: 3 });
    try { this.data = JSON.parse(localStorage.getItem("last") ?? "null"); } catch {}
    this.input = InputState.new({ placeholder: "Filter: id, task, session, text…" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    this.answer = TextareaState.new({ placeholder: "Your answer or question…", rows: 4 });
    this.message = null; // {task}: the Message dialog, a note to the manager
    this.messageText = TextareaState.new({ placeholder: "Your message to the manager…", rows: 6 });
    this.blockFor = null; // the subtask ID whose Block box is open
    this.okConfirm = null; // the answer whose OK waits for its second press (okPress)
    this.blockText = TextareaState.new({ placeholder: "What does it wait for? (a build, a team, a ticket…)", rows: 2 });
    this.okFor = null; // the subtask ID whose OK box (why it is done) is open
    this.okText = TextareaState.new({ placeholder: "Why is it done? (what it delivered, what you checked)", rows: 2 });
    if (checking()) return;
    this.load(cx);
    // `.copy-error` copies the last error (its toast sends it when clicked); `.dock` / `.undock` as the buttons;
    // `.details <ID>` opens a subtask's Details, `.dock-reader` docks the open text, `.undock-reader` /
    // `.close-reader` act in the Details tab.
    // `harness-overview.drafts` opens the Drafts dialog, `.message` the Message dialog, `.refresh` rereads, `.task <name>` / `.task`
    // (all) pick the task (keys can name them).
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "drafts") { this.showDrafts = !this.showDrafts; cx.notify(); }
        if (c === "refresh") this.load(cx);
        if (c === "copy-error") this.copyError(this.lastError, cx);
        const m = boardMode(props());
        if (typeof c === "string" && c.startsWith("details ") && m !== "reader") this.details(c.slice(8).trim(), cx);
        if (c === "dock-reader" && m !== "reader" && this.reader && hasNode(layout(), READER.child)) this.dockReader(cx);
        if ((c === "undock-reader" || c === "close-reader") && m === "reader") this.undockReader(c === "close-reader", cx);
        if (this.config && (c === "dock" && boardMode(props()) === "dialog" || c === "undock" && boardMode(props()) === "docked")) this.place(c, cx);
        if (c === "message") this.openMessage(cx);
        if (c === "task") this.setTaskFilter(null, cx);
        else if (typeof c === "string" && c.startsWith("task ")) this.setTaskFilter(c.slice(5).trim() || null, cx);
      }
    });
    cx.timer.every(15000, (cx) => {
      if (boardMode(props()) !== "reader" && dueRefresh(this, Date.now())) this.load(cx);
    });
  }

  // A failed action: a toast that copies its text when clicked (copy-error above).
  fail(error) {
    this.lastError = error || "failed";
    notify(errorToast(this.lastError));
  }

  copyError(text, cx) {
    if (!text) return;
    cx.write_to_clipboard(text);
    notify({ title: "Error copied", level: "success", timeout: 2500 });
  }

  // The config (re-read every time, so editing it needs no restart), then the board.
  load(cx) {
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.config = parseConfig(await readTextFile(`${appHome()}/${CONFIG_PATH}`));
        // ⌘⇧H with "open": "docked": the dialog takes you to the Harness board tab and closes
        if (this.config && !this.placed) {
          this.placed = true;
          if (this.follow(openPlan(this.config, boardMode(props()), shared("layout"), "start"))) return;
        }
        if (this.config && boardMode(props()) !== "reader") { // the Details tab reads no board
          const d = await this.call(["json"]);
          if (d.ok) {
            this.data = d;
            this.error = null;
            try { localStorage.setItem("last", JSON.stringify(d)); } catch {}
          } else this.error = d.error ?? "the board command failed";
        }
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.loading = false;
      this.loadedAt = Date.now();
      cx.notify();
    });
  }

  // Runs an openPlan's Herdr commands; closes this dialog when it says so (true then).
  follow(plan) {
    for (const [name, args] of plan.run) run(name, args);
    if (plan.close) this.dismiss();
    return plan.close;
  }

  // Dock / Undock: save the choice in config.json ("open"), so the next ⌘⇧H follows it, then move.
  place(why, cx) {
    const plan = openPlan(this.config, boardMode(props()), shared("layout"), why);
    cx.spawn(async () => {
      const path = `${appHome()}/${CONFIG_PATH}`;
      try {
        const text = await readTextFile(path);
        const next = withOpen(text, plan.save);
        if (next) await writeTextFile(path, next, text);
      } catch (e) {
        this.fail(`could not save "open": ${plan.save} in ${path}: ${e?.message ?? e}`);
      }
      this.follow(plan);
    });
  }

  // Runs the board command with these arguments; its stdout is one JSON object.
  async call(args) {
    const r = await exec("sh", shellArgs(this.config.command, args), { on: this.config.on, timeout: 90000 });
    try { return JSON.parse(r.stdout); } catch {
      return { ok: false, error: (r.stderr || r.stdout || `exit ${r.code}`).trim().split("\n").slice(-3).join(" ") };
    }
  }

  // An action, then a fresh board. `done` says what happened.
  act(key, args, cx, done) {
    if (this.busy) return;
    this.busy = key;
    cx.notify();
    cx.spawn(async (cx) => {
      let res;
      try { res = await this.call(args); } catch (e) { res = { ok: false, error: String(e?.message ?? e) }; }
      this.busy = null;
      if (res.ok) {
        if (done) notify({ title: done(res), level: "success", timeout: 4000 });
        if (this.edit?.key === key) { this.edit = null; this.answer.set_value(""); }
        if (this.draftEdit && key === `edit-${this.draftEdit}`) this.draftEdit = null;
      } else this.fail(res.error);
      this.load(cx);
    });
  }

  escape(cx) {
    if (boardMode(props()) === "reader") return; // the Details tab: Undock or Close
    const step = escapeStep(this);
    if (step === "close") return this.dismiss();
    if (step === "reader") this.closeReader();
    else if (step === "message") this.message = null;
    else if (step === "taskMenu") this.taskMenu = false;
    else if (step === "draftEdit") this.draftEdit = null;
    else if (step === "drafts") this.showDrafts = false;
    else if (step === "stats") this.showStats = false;
    else if (step === "edit") this.edit = null;
    else if (step === "block") this.blockFor = null;
    else if (step === "okReason") this.okFor = null;
    else if (step === "ok") this.okConfirm = null;
    else if (step === "query") { this.query = ""; this.input.set_value(""); }
    // The answer box or filter had the keyboard; give it back to the page so Esc keeps working.
    this.focus.focus();
    cx.notify();
  }

  dismiss() {
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  openEditor(key, title, cx, inReader = false) {
    this.edit = this.edit?.key === key && Boolean(this.edit.inReader) === inReader ? null : { key, title, inReader };
    this.answer.set_value("");
    if (this.edit) this.answer.focus();
    cx.notify();
  }

  // A link in card text: `session:<address>` goes to that session, `result:<n>` (in Details) opens that
  // result file in the reader, anything else opens the link-actions menu (Open / Copy / Show).
  openLink(url, cx) {
    if (url.startsWith("session:")) return this.goTo(url.slice("session:".length));
    const k = resultIndex(url);
    if (k !== null) return this.openResult(k, cx);
    try { openOverlay(linkMenu(url)); } catch {
      const [cmd, pre] = opener();
      exec(cmd, [...pre, url]).catch(() => {});
    }
  }

  // Markdown with clickable links (see openLink).
  // A web link asks only on ⌘-click (see linkPress): the release is judged a moment after the click,
  // whichever of the two Herdr delivers first.
  linkText(id, md, selectable) {
    return div().id(`${id}-up`).w_full()
      .on_window_mouse_up("left", (e) => { this.release = { modifiers: e.modifiers, at: Date.now() }; })
      .child(TextView.markdown(id, md).selectable(selectable).w_full().on_link_click((url, cx) => {
        if (!/^https?:/i.test(url)) return this.openLink(url, cx);
        cx.timer.after(50, (cx) => { if (linkPress(this.release, Date.now(), MAC)) this.openLink(url, cx); });
      }));
  }

  setTaskFilter(value, cx) {
    this.taskFilter = value;
    this.taskMenu = false;
    try { localStorage.setItem("taskFilter", JSON.stringify(value)); } catch {}
    cx.notify();
  }

  goTo(address) {
    if (agents().some((a) => a.address === address)) run("agent.focus", { terminal: address });
    else run("terminal.peek", { terminal: address });
    this.dismiss();
  }

  // --- pieces ----------------------------------------------------------------------------

  btn(t, id, text, onClick, { primary = false, disabled = false, tip } = {}) {
    return div().id(id).flex_none().px(8).py(3).rounded(6).text_size(12)
      .border(1).border_color(primary ? t.accent : t.border)
      .bg(primary ? t.accent + "33" : t.chrome)
      .text_color(disabled ? t.dim : t.foreground)
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(text);
  }

  chip(t, id, text, color, tip) {
    return div().id(id).flex_none().max_w(220).truncate().px(5).py(1).rounded(4).bg((color ?? t.dim) + "26").text_size(10.5).text_color(color ?? t.dim)
      .when(Boolean(tip), (el) => el.tooltip(tip)).child(text);
  }

  sessionChip(t, id, s) {
    const color = s.status ? t[s.status] ?? t.foreground : t.dim;
    return h_flex().id(id).flex_none().gap(4).items_center().px(5).py(1).rounded(4).border(1).border_color(t.border).text_size(10.5)
      .text_color(s.status ? t.foreground : t.dim)
      .when(Boolean(s.status), (el) => el.cursor_pointer().hover((x) => x.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); this.goTo(s.address); }))
      .tooltip(s.status ? `${s.address}: ${s.status} — go to it` : `${s.address}: not running`)
      .child(div().size(6).rounded(3).flex_none().bg(color))
      .child(s.address);
  }

  linkChip(t, id, url) {
    const short = url.replace(/^https?:\/\/(www\.)?/, "").replace(/^([^/]+)\/.*?([^/]+\/[^/]+)$/, "$1/…/$2");
    return div().id(id).flex_none().max_w(260).truncate().px(5).py(1).rounded(4).text_size(10.5).text_color(t.accent).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(`${url} — ⌘-click for Open / Copy / Show`)
      .on_click((e, cx) => { cx.stop_propagation(); if (linkPress({ modifiers: e.modifiers, at: Date.now() }, Date.now(), MAC)) this.openLink(url, cx); })
      .child(short);
  }

  // Markdown with clickable links (URLs, and the card's sessions). Long text is cut short so cards
  // stay small; "more" opens it whole in the reader window.
  // `whole`: a function giving the markdown the reader shows instead (a question's whole thread);
  // it runs only on click, so render never pays for it.
  // `acts`: the card's buttons, shown in the reader too (see readerActs). `always`: show "more" even
  // when the text isn't cut (a question card's preview: the thread holds more).
  body(t, id, md, sessions = [], size = 12, title = "", whole = null, { acts = null, always = false } = {}) {
    const addrs = sessions.map((s) => s.address).join("\n");
    const { text, cut } = shortText(md ?? "", addrs);
    return v_flex().id(`${id}-body`).w_full().min_w(0).text_size(size).text_color(t.foreground)
      // Not while the reader is open: a selection spans every selectable text under the drag,
      // so a drag in the reader also picked up the cards behind it.
      .child(this.linkText(`${id}-md`, text, !this.reader))
      .when(cut || always, (el) => el.child(div().id(`${id}-more`).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .tooltip("Read it all")
        .on_click((_e, cx) => { cx.stop_propagation(); this.openReader(shortTitle(title), whole ? whole() : formatText(fullText(md ?? "", addrs)), acts, cx); })
        .child("more")));
  }

  // Details: everything the harness holds about a subtask (`detail ID`, read now) in the reader.
  details(sid, cx) {
    const r = { title: `${sid} · details`, md: "Reading…", acts: detailActs(sid), results: [], sid };
    this.reader = r;
    cx.notify();
    cx.spawn(async (cx) => {
      let d;
      try { d = await this.call(["detail", sid]); } catch (e) { d = { ok: false, error: String(e?.message ?? e) }; }
      if (this.reader !== r) return;
      r.md = formatText(detailMarkdown(d));
      r.results = d.results ?? [];
      cx.notify();
    });
  }

  // A result file named in Details, in the reader; "Back to details" returns.
  openResult(k, cx) {
    const back = this.reader;
    const res = back?.results?.[k];
    if (!res?.md) return;
    this.reader = { title: res.path.split("/").pop(), md: formatText(res.md), results: [],
      acts: { extra: (t) => [this.btn(t, "rd-back", "Back to details", (cx) => { this.reader = back; cx.notify(); })] } };
    cx?.notify();
  }

  // A done or closed subtask in the Closed list under FYI: one line; it or Details opens Details.
  closedRow(t, x) {
    const id = `cl-${x.id}`;
    return h_flex().id(id).w_full().gap(6).items_center().px(8).py(4).rounded(6).bg(t.surface).border(1).border_color(t.border)
      .cursor_pointer().hover((st) => st.bg(t.hover)).tooltip(x.last || x.title || x.id)
      .on_click((_e, cx) => this.details(x.id, cx))
      .child(div().flex_none().font_semibold().text_size(11.5).text_color(t.foreground).child(x.id))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(x.title ?? ""))
      .child(this.chip(t, `${id}-st`, x.state, t.dim))
      .when(Boolean(x.updated), (el) => el.child(this.chip(t, `${id}-up`, x.updated.slice(0, 10), t.dim, x.updated)))
      .child(this.detailsBtn(t, id, x.id));
  }

  detailsBtn(t, id, sid) {
    return this.btn(t, `${id}-details`, "Details", (cx) => this.details(sid, cx),
      { tip: "Everything about this subtask: its fields, messages, history and result files" });
  }

  openReader(title, md, acts, cx) {
    this.reader = { title, md, acts };
    cx.notify();
  }

  // Closing the reader moves an answer box opened in it to its card, text and all.
  // Dock: the reader's text moves to the Details tab (layouts/agent-deck.json), which shows it full size
  // beside the terminals and the board; the ⌘⇧H dialog closes too, or it would cover the tab.
  dockReader(cx) {
    setShared(READER.key, { docked: { ...dockedText(this.reader), at: Date.now() }, undock: null });
    this.closeReader();
    run("layout.select", { stack: READER.stack, child: READER.child });
    if (boardMode(props()) === "dialog") this.dismiss();
    cx.notify();
  }

  // In the Details tab. Undock: the text goes back to the board's reader (its tab takes it, takeUndock).
  // Close: the tab empties. Either way the Harness board tab shows again.
  undockReader(close, cx) {
    const r = this.reader;
    setShared(READER.key, { docked: null, undock: close || !r ? null : { at: Date.now(), title: r.title, md: r.md, sid: r.sid } });
    this.reader = null;
    run("layout.select", { stack: READER.stack, child: "harness-tab" });
    cx.notify();
  }

  // What the shared value asks of this copy, at render: the Details tab shows what was docked; a board
  // copy opens a text Undock sent back. Details are re-read (by ID), so they come after this render.
  syncDocked(mode, cx) {
    const v = shared(READER.key);
    if (mode === "reader") {
      const dk = v?.docked;
      if (!dk) { if (this.dockSeen) { this.dockSeen = null; this.reader = null; } return; }
      if (dk.at === this.dockSeen) return;
      this.dockSeen = dk.at;
      if (dk.sid) cx.timer.after(0, (cx) => this.details(dk.sid, cx));
      else this.reader = { title: dk.title, md: dk.md, results: [] };
      return;
    }
    const u = takeUndock(v, this.undockSeen, Date.now());
    if (!u) return;
    this.undockSeen = u.at;
    if (u.sid) cx.timer.after(0, (cx) => this.details(u.sid, cx));
    else this.reader = { title: u.title, md: u.md, results: [] };
  }

  // The Details tab: a docked text full size, with Copy all, Undock and Close.
  readerTab(t, cx) {
    const r = this.reader;
    const root = v_flex().size_full().min_h(0).bg(t.background ?? t.chrome);
    if (!r) return root.child(div().p(24).text_color(t.dim).child("Nothing docked. Press Dock in a Details view or in a text opened with more."));
    return root
      .child(h_flex().h(44).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(r.title || "Text"))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`Select a part + ${MAC ? "⌘C" : "Ctrl+C"} to copy it`))
        .child(this.btn(t, "rt-copy", r.copied ? "Copied" : "Copy all", (cx) => {
          cx.write_to_clipboard(r.md);
          r.copied = true;
          cx.notify();
          cx.timer.after(2000, (cx) => { if (this.reader === r) { r.copied = false; cx.notify(); } });
        }, { tip: "Copy the whole text (markdown) to the clipboard" }))
        .when(Boolean(r.sid), (el) => el.child(this.btn(t, "rt-reload", "Refresh", (cx) => this.details(r.sid, cx), { tip: `Read ${r.sid}'s Details again` })))
        .child(this.btn(t, "rt-undock", "Undock", (cx) => this.undockReader(false, cx), { tip: "Back into the board's reader" }))
        .child(this.btn(t, "rt-close", "Close", (cx) => this.undockReader(true, cx), { tip: "Empty this tab and show the board" })))
      .children(this.readerText(t, "rt", r))
      .when(Boolean(r.acts), (el) => el.child(this.readerFoot(t, r.acts)));
  }

  // The reader's text, and for Details its short links: one per part (the head, each report, Messages,
  // each message, History, Results; see readerParts), above the text, each scrolling its part to the top.
  // Each part is its own text, so a selection stays within one part; Copy all still copies the whole.
  readerText(t, pre, r) {
    if (r.partsOf !== r.md) { r.parts = readerParts(r.md); r.partsOf = r.md; } // Details arrive after "Reading…"
    const parts = r.parts;
    const body = v_flex().id(`${pre}-body`).flex_1().min_h(0).px(24).py(16).overflow_y_scrollbar().text_size(14).text_color(t.foreground);
    if (parts.length < 2) return [body.child(this.linkText(`${pre}-md`, r.md, true))];
    const link = (p, i) => div().id(`${pre}-j-${i}`).flex_none().px(6).py(1).rounded(4).text_size(11.5)
      .text_color(p.group === "message" ? t.foreground : t.accent).when(p.group === "message", (x) => x.bg(t.chrome))
      .cursor_pointer().hover((x) => x.bg(t.hover)).tooltip(`Go to ${p.label}`)
      .on_click((_e, cx) => { cx.stop_propagation(); this.jumpTo(i, parts.length, cx); })
      .child(p.label);
    const row = (group, head) => {
      const items = parts.map((p, i) => [p, i]).filter(([p]) => p.group === group);
      return h_flex().flex_wrap().gap(4).items_center()
        .when(Boolean(head), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(head)))
        .children(items.map(([p, i]) => link(p, i)));
    };
    const hasMsgs = parts.some((p) => p.group === "message");
    const nav = v_flex().id(`${pre}-nav`).flex_none().px(16).py(6).gap(4).border_b(1).border_color(t.border)
      .child(row("section", "Go to:"))
      .when(hasMsgs, (el) => el.child(row("message", "Messages:")));
    return [nav, body.gap(14).track_scroll(this.readerScroll)
      .children(parts.map((p, i) => div().id(`${pre}-p-${i}`).w_full().child(this.linkText(`${pre}-md-${i}`, p.md, true))))];
  }

  // Part `i` to the top of the reader: a scroll handle only reveals an item with the smallest move, so
  // go to the end first; the way back up then stops with the part at the top.
  jumpTo(i, n, cx) {
    this.readerScroll.scroll_to_item(n - 1);
    cx.notify();
    cx.timer.after(30, (cx) => { this.readerScroll.scroll_to_item(i); cx.notify(); });
  }

  closeReader() {
    if (this.edit?.inReader) this.edit = { ...this.edit, inReader: false };
    this.reader = null;
  }

  // The answer box is open on the card itself (not in the reader).
  editingOnCard(key) { return this.edit?.key === key && !this.edit.inReader; }

  // The reader's foot: its card's answer box when opened here, else the card's buttons
  // (acts.ask: {key, label, title} opens the box here; acts.extra(t): more buttons, e.g. ACK and OK).
  readerFoot(t, acts) {
    const key = acts.ask?.key;
    const notes = key ? notesFor(this.view?.draft, key) : [];
    const here = key && this.edit?.key === key && this.edit.inReader;
    return v_flex().id("rd-foot").flex_none().px(16).py(10).gap(6).border_t(1).border_color(t.border)
      .when(notes.length > 0, (el) => el.child(this.drafts(t, "rd", notes)))
      .child(here ? this.editor(t, key, notes.length > 0)
        : h_flex().gap(6).items_center()
          .when(Boolean(key), (el) => el.child(this.btn(t, "rd-ask", notes.length ? `${acts.ask.label} / send drafts` : acts.ask.label,
            (cx) => this.openEditor(key, acts.ask.title, cx, true), { disabled: Boolean(this.busy) })))
          .child(div().flex_1())
          .children(acts.extra ? acts.extra(t) : []));
  }

  // The reader: one long text, formatted, in a big scrolling window. Esc / outside click / ✕ close it.
  readerDialog(t) {
    const r = this.reader;
    const close = (cx) => { this.closeReader(); cx.notify(); };
    const panel = v_flex().id("reader").w("90%").h(900).max_w_full().max_h_full().min_h(0).rounded(10).bg(t.popover ?? t.surface).border(1).border_color(t.border).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().h(44).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(r.title || "Text"))
        // Copy: the text as shown here (markdown, links and all) to the clipboard. A part: select it
        // and press ⌘C (Ctrl+C), which the text view handles itself; a mod can't read the selection.
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`Select a part + ${MAC ? "⌘C" : "Ctrl+C"} to copy it`))
        .child(this.btn(t, "rd-copy", r.copied ? "Copied" : "Copy all", (cx) => {
          cx.write_to_clipboard(r.md);
          r.copied = true;
          cx.notify();
          cx.timer.after(2000, (cx) => { if (this.reader === r) { r.copied = false; cx.notify(); } });
        }, { tip: "Copy the whole text (markdown) to the clipboard. For a part, select it and press ⌘C / Ctrl+C" }))
        .when(hasNode(layout(), READER.child), (el) => el.child(this.btn(t, "rd-dock", "Dock", (cx) => this.dockReader(cx),
          { tip: "Read it in its own tab (Details), beside the terminals and the board" })))
        .child(this.btn(t, "rd-close-btn", "Close", (cx) => close(cx), { tip: "Close (Esc)" })))
      .children(this.readerText(t, "rd", r))
      .when(Boolean(r.acts), (el) => el.child(this.readerFoot(t, r.acts)));
    return div().id("reader-backdrop").absolute().inset_0()
      // Wheel events otherwise also reach the board under the dialog and scroll its columns.
      .on_scroll_wheel((_e, cx) => cx.stop_propagation()).flex().items_center().justify_center().py(32).bg("#00000099")
      .on_click((_e, cx) => close(cx))
      .child(panel);
  }

  // The notes saved for this card, each with ✕.
  drafts(t, id, notes) {
    return v_flex().gap(3).children(notes.map((n) => h_flex().id(`${id}-d-${n.nid}`).gap(6).items_start().px(6).py(3).rounded(4).bg(t.chrome).border(1).border_color(t.border)
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child("draft"))
      .child(div().flex_1().min_w(0).whitespace_normal().text_size(11.5).text_color(t.foreground).child(n.text))
      .child(div().id(`${id}-dx-${n.nid}`).flex_none().text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.blocked)).tooltip("Delete this draft")
        .on_click((_e, cx) => { cx.stop_propagation(); this.act(`del-${n.nid}`, ["draft", "del", n.nid], cx); })
        .child(svg("mods/workspace-chrome/x.svg").size(11)))));
  }

  // The answer box under a card: Send (now, this card only) or Save draft.
  editor(t, key, hasDrafts) {
    const busy = this.busy === key;
    return v_flex().id(`ed-${key}`).gap(6).pt(4)
      .child(Textarea.new(this.answer).w_full().text_size(12).rounded(6).border(1).border_color(t.accent).bg(t.chrome).p(6))
      .child(h_flex().gap(6).items_center()
        .child(this.btn(t, `ed-send-${key}`, busy ? "Sending…" : "Send", (cx) => {
          const args = sendArgs(key, this.answer.value(), hasDrafts);
          if (!args) return notify({ title: "Nothing to send", body: "Type your answer first", level: "warning", timeout: 4000 });
          this.act(key, args, cx, (r) => `Sent to the manager${r.pinged ? "" : " (not pinged: it is busy with a dialog)"}`);
        }, { primary: true, disabled: Boolean(this.busy), tip: "Send now, with this card's saved drafts" }))
        .child(this.btn(t, `ed-save-${key}`, "Save draft", (cx) => {
          const text = this.answer.value();
          if (text.trim()) this.act(key, ["draft", "add", key, text], cx, () => "Draft saved");
        }, { disabled: Boolean(this.busy), tip: "Keep it in the draft; send it later" }))
        .child(this.btn(t, `ed-cancel-${key}`, "Cancel", (cx) => { this.edit = null; cx.notify(); }))
        .child(div().flex_1())
        .child(div().text_size(10.5).text_color(t.dim).child("Esc closes")));
  }

  card(t, i) {
    const id = `it-${i.qkey}`;
    const editing = this.editingOnCard(i.qkey);
    const head = cardTitle(i);
    // OK on a card that holds an answered thread (the script folds it in and gives its batch as `ok`).
    // On a subtask OK closes it, with your reason: under the card (blockRow); in the reader it opens that box.
    const okBtn = (t, pre, done = () => {}) => (subtaskId(i.id)
      ? (pre === "rd-it" ? [this.btn(t, `${pre}-ok`, "OK", (cx) => { done(cx); this.openOk(i.id, cx); },
        { primary: true, disabled: Boolean(this.busy), tip: "Close this subtask: say why it is done" })] : [])
      : i.ok && qs === "answered" ? this.okButtons(t, pre, i.ok, done) : []);
    const acts = { ask: { key: i.qkey, label: "Answer", title: head }, extra: (t) => okBtn(t, "rd-it", (cx) => { this.closeReader(); cx.notify(); }) };
    const qs = i.question;
    const extra = (i.links ?? []).filter((u) => !(i.text ?? "").includes(u));
    return v_flex().id(id).flex_none().w_full().px(10).py(8).gap(5).rounded(8).bg(t.surface)
      .border(1).border_color(editing ? t.accent : i.column === "Urgent" ? t.blocked : t.border)
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_none().font_semibold().text_size(12).text_color(t.foreground).child(head))
        .when(Boolean(i.group && head !== i.group), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(i.group)))
        .when(!(i.group && head !== i.group), (el) => el.child(div().flex_1()))
        .when(Boolean(i.due), (el) => el.child(this.chip(t, `${id}-due`, `due ${i.due}`, t.working)))
        .when(Boolean(qs), (el) => el.child(this.chip(t, `${id}-qs`, QS_WORD[qs] ?? qs, qs === "answered" ? t.done : t.accent)))
        .when(Boolean(i.age), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(i.age))))
      .child(this.body(t, id, i.text, i.sessions, 12, head, null, { acts }))
      .when(Boolean(i.rec), (el) => el.child(h_flex().gap(4).items_start().text_color(t.done)
        .child(div().flex_none().text_size(11.5).child("★"))
        .child(this.body(t, `${id}-rec`, i.rec, i.sessions, 11.5, `${head} · recommendation`, null, { acts }))))
      // Links the text already shows (as a link) aren't repeated as chips.
      .when(i.tasks.length + i.sessions.length + extra.length > 0, (el) => el.child(h_flex().flex_wrap().gap(4)
        .children(i.tasks.map((x) => this.chip(t, `${id}-t-${x}`, x, t.accent)))
        .children(i.sessions.map((s) => this.sessionChip(t, `${id}-s-${s.address}`, s)))
        .children(extra.slice(0, 4).map((u, k) => this.linkChip(t, `${id}-l-${k}`, u)))))
      .when(i.draft.length > 0, (el) => el.child(this.drafts(t, id, i.draft)))
      .child(editing ? this.editor(t, i.qkey, i.draft.length > 0)
        : h_flex().gap(6).child(this.btn(t, `${id}-ans`, i.draft.length ? "Answer / send drafts" : "Answer", (cx) => this.openEditor(i.qkey, head, cx), { disabled: Boolean(this.busy) }))
          .child(div().flex_1()).children(okBtn(t, id)))
      .when(Boolean(subtaskId(i.id)), (el) => el.child(this.blockRow(t, id, i.id, { block: i.column !== "FYI" })));
  }

  // Saved drafts under `key`, then the answer box or the button that opens it (Ask / Answer…).
  askRow(t, id, key, label, title) {
    const notes = notesFor(this.view?.draft, key);
    return v_flex().id(`${id}-ask`).gap(5)
      .when(notes.length > 0, (el) => el.child(this.drafts(t, id, notes)))
      .child(this.editingOnCard(key) ? this.editor(t, key, notes.length > 0)
        : h_flex().gap(6).child(this.btn(t, `${id}-askbtn`, notes.length ? `${label} / send drafts` : label, (cx) => this.openEditor(key, title, cx),
          { disabled: Boolean(this.busy), tip: "Ask the manager about this; your text goes with its context" })));
  }

  // OK on a subtask: a box for why it is done, then `close ID REASON` (inbox/<task>@<ID>@done.txt).
  openOk(sid, cx) {
    this.okFor = sid; this.blockFor = null; this.okText.set_value(""); this.okText.focus(); cx.notify();
  }

  okBox(t, id, sid) {
    const busy = this.busy === `close-${sid}`;
    return v_flex().id(`${id}-okbox`).gap(6).pt(4)
      .child(Textarea.new(this.okText).w_full().text_size(12).rounded(6).border(1).border_color(t.done ?? t.accent).bg(t.chrome).p(6))
      .child(h_flex().gap(6).items_center()
        .child(this.btn(t, `${id}-ok-go`, busy ? "Closing…" : `Close ${sid}`, (cx) => {
          const args = closeArgs(sid, this.okText.value());
          if (!args) return;
          this.okFor = null;
          this.act(`close-${sid}`, args, cx, (r) => `[${sid}] closed${r.pinged ? "" : " (manager not pinged: it is busy with a dialog)"}`);
        }, { primary: true, disabled: Boolean(this.busy), tip: "Only this closes a subtask: the manager sets it done with your reason" }))
        .child(this.btn(t, `${id}-ok-cancel`, "Cancel", (cx) => { this.okFor = null; cx.notify(); })));
  }

  // Details, OK (close it, saying why) and Block: a box for what it waits for, then `block ID REASON`
  // (the card moves to Blocked). `block` false: no Block (an FYI card).
  blockRow(t, id, sid, { block = true } = {}) {
    if (!subtaskId(sid)) return div();
    if (this.okFor === sid) return this.okBox(t, id, sid);
    if (this.blockFor !== sid || !block) {
      return h_flex().gap(6).child(this.detailsBtn(t, id, sid)).child(div().flex_1())
        .when(block, (el) => el.child(this.btn(t, `${id}-block`, "Block", (cx) => {
          this.blockFor = sid; this.okFor = null; this.blockText.set_value(""); this.blockText.focus(); cx.notify();
        }, { disabled: Boolean(this.busy), tip: "Park it in Blocked: it waits for something; the manager pauses its agent" })))
        .child(this.btn(t, `${id}-ok`, "OK", (cx) => this.openOk(sid, cx),
          { primary: true, disabled: Boolean(this.busy), tip: "Close this subtask: say why it is done (only this closes one)" }));
    }
    const busy = this.busy === `block-${sid}`;
    return v_flex().id(`${id}-blockbox`).gap(6).pt(4)
      .child(Textarea.new(this.blockText).w_full().text_size(12).rounded(6).border(1).border_color(t.accent).bg(t.chrome).p(6))
      .child(h_flex().gap(6).items_center()
        .child(this.btn(t, `${id}-block-go`, busy ? "Blocking…" : "Block", (cx) => {
          const args = blockArgs(sid, this.blockText.value());
          if (!args) return;
          this.blockFor = null;
          this.act(`block-${sid}`, args, cx, (r) => `[${sid}] blocked${r.pinged ? "" : " (manager not pinged: it is busy with a dialog)"}`);
        }, { primary: true, disabled: Boolean(this.busy), tip: "Send it to the manager now" }))
        .child(this.btn(t, `${id}-block-cancel`, "Cancel", (cx) => { this.blockFor = null; cx.notify(); })));
  }

  // A Blocked card: what it waits for, since when, its agent; Unblock sends it back to work.
  parkedCard(t, x) {
    const id = `pk-${taskLabel(x)}`;
    const b = x.block ?? {};
    const acts = { ask: { key: taskKey(x), label: "Ask", title: taskLabel(x) } };
    const color = t.ansi3 ?? t.blocked;
    return v_flex().id(id).flex_none().w_full().px(10).py(8).gap(5).rounded(8).bg(t.surface).border(1).border_color(color)
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_none().font_semibold().text_size(12).text_color(t.foreground).child(taskLabel(x)))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(x.title ?? ""))
        .when(Boolean(b.since), (el) => el.child(this.chip(t, `${id}-since`, b.since, t.dim))))
      .child(div().text_size(12).font_semibold().text_color(color).whitespace_normal().child(blockLine(b)))
      .when(Boolean(x.last), (el) => el.child(this.body(t, `${id}-last`, `last: ${x.last}`, x.sessions, 11.5, `${taskLabel(x)} · last`, null, { acts })))
      .when(x.sessions.length > 0, (el) => el.child(h_flex().flex_wrap().gap(4).children(x.sessions.map((s) => this.sessionChip(t, `${id}-s-${s.address}`, s)))))
      .child(h_flex().gap(6).items_center()
        .child(this.detailsBtn(t, id, x.id))
        .child(div().flex_1())
        .child(this.btn(t, `${id}-unblock`, this.busy === `unblock-${x.id}` ? "…" : "Unblock", (cx) => {
          this.act(`unblock-${x.id}`, blockArgs(x.id, null), cx, (r) => `[${x.id}] unblock sent${r.pinged ? "" : " (manager not pinged: it is busy with a dialog)"}`);
        }, { primary: true, disabled: Boolean(this.busy) || b.pending === "unblock", tip: "It no longer waits: the manager resumes its agent" })))
      .child(this.askRow(t, id, taskKey(x), "Ask", taskLabel(x)));
  }

  taskCard(t, x) {
    const id = `tk-${taskLabel(x)}`;
    const waiting = x.column === "Waiting on you";
    const acts = { ask: { key: taskKey(x), label: "Ask", title: taskLabel(x) } };
    return v_flex().id(id).flex_none().w_full().px(10).py(8).gap(5).rounded(8).bg(t.surface).border(1).border_color(waiting ? t.blocked : t.border)
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_none().font_semibold().text_size(12).text_color(t.foreground).child(taskLabel(x)))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(x.title ?? ""))
        .when(waiting, (el) => el.child(this.chip(t, `${id}-w`, "waiting on you", t.blocked))))
      .child(this.body(t, `${id}-state`, x.state, x.sessions, 11.5, taskLabel(x), null, { acts }))
      .when(Boolean(x.last), (el) => el.child(this.body(t, `${id}-last`, `last: ${x.last}`, x.sessions, 12, `${taskLabel(x)} · last`, null, { acts })))
      .when(x.sessions.length > 0, (el) => el.child(h_flex().flex_wrap().gap(4).children(x.sessions.map((s) => this.sessionChip(t, `${id}-s-${s.address}`, s)))))
      .child(this.askRow(t, id, taskKey(x), "Ask", taskLabel(x)))
      .child(this.blockRow(t, id, x.id));
  }

  // A card's title: a link reads as people name it (app!183) and opens on click; the full name on hover.
  title(t, id, name, maxW, label = null) {
    const isUrl = /^https?:\/\//.test(name ?? "");
    return div().id(id).flex_shrink_1().min_w(0).max_w(maxW).truncate().font_semibold().text_size(12).text_color(isUrl ? t.accent : t.foreground)
      .tooltip(name ?? "")
      .when(isUrl, (el) => el.cursor_pointer().hover((s) => s.underline()).on_click((e, cx) => { cx.stop_propagation(); if (linkPress({ modifiers: e.modifiers, at: Date.now() }, Date.now(), MAC)) this.openLink(name, cx); }))
      .child(label ?? shortTitle(name));
  }

  setAck(b, on, cx) {
    const k = ackKey(b);
    const rest = keepAcks(this.acks, this.view?.batches ?? []).filter((x) => x !== k);
    this.acks = on ? [...rest, k] : rest;
    try { localStorage.setItem("acks", JSON.stringify(this.acks)); } catch {}
    cx.notify();
  }

  // A batch's own buttons: ACK / Un-ACK and OK. `pre`: id prefix (the reader has its own copies);
  // `done`: runs after ACK, Un-ACK or OK (the reader closes, since the batch moves).
  // OK on an answer (`sent`: its thread): two presses (okPress). The first turns it into
  // "Accept answer?" + Cancel; the second runs `ok SENT`, which closes the thread for good.
  okButtons(t, pre, sent, done = () => {}) {
    const press = (cx) => {
      const p = okPress(this.okConfirm, sent);
      this.okConfirm = p.confirm;
      if (p.run) { this.act(`ok-${sent}`, ["ok", sent], cx, () => "Answer accepted"); done(cx); } else cx.notify();
    };
    if (this.okConfirm !== sent) {
      return [this.btn(t, `${pre}-ok`, this.busy === `ok-${sent}` ? "…" : "OK", press,
        { primary: true, disabled: Boolean(this.busy), tip: "Accept the answer (asks once more): the manager closes the thread" })];
    }
    return [this.btn(t, `${pre}-ok-no`, "Cancel", (cx) => { this.okConfirm = null; cx.notify(); }),
      this.btn(t, `${pre}-ok-yes`, "Accept answer?", press,
        { primary: true, disabled: Boolean(this.busy), tip: "Yes: tell the manager the answer is OK; its thread closes" })];
  }

  batchButtons(t, b, acked, pre, done = () => {}) {
    return [
      ...(b.status === "answered" && !acked ? [this.btn(t, `${pre}-ack`, "ACK", (cx) => { this.setAck(b, true, cx); done(cx); },
        { tip: "Read, nothing to send: hide it under ACKs. The manager isn't told; a new answer brings it back" })] : []),
      ...(acked ? [this.btn(t, `${pre}-unack`, "Un-ACK", (cx) => { this.setAck(b, false, cx); done(cx); }, { tip: "Back to the open questions" })] : []),
      ...(b.status === "answered" ? this.okButtons(t, pre, b.sent, done) : []),
    ];
  }

  // A thread card (a batch the script still sends, e.g. a message for a new subtask), kept small: per entry its title, the newest answer (else question) cut short,
  // and one "more" that opens the whole thread in the reader, with the same buttons at its foot.
  batchCard(t, b, known = [], acked = false) {
    const id = `qb-${b.sent}`;
    const last = b.entries.length - 1;
    const batchBtns = this.batchButtons(t, b, acked, id);
    const closeReader = (cx) => { this.closeReader(); cx.notify(); };
    return v_flex().id(id).flex_none().w_full().px(10).py(8).gap(6).rounded(8).bg(t.surface).border(1).border_color(b.status === "answered" ? t.done : t.border)
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(`batch ${b.sent}`))
        .child(this.chip(t, `${id}-st`, QS_WORD[b.status] ?? b.status, b.status === "answered" ? t.done : t.accent)))
      .children(b.entries.map((e, k) => {
        const eid = `${id}-e${k}`;
        const editing = this.editingOnCard(e.key);
        const askLabel = e.answers.length > 0 ? "Ask more" : "Ask";
        const thread = () => threadMarkdown(e.name, threadOf(this.view?.batches, e.name), (x) => formatText(linkify(repairCut(x), known)));
        const acts = { ask: { key: e.key, label: askLabel, title: e.name }, extra: (t) => this.batchButtons(t, b, acked, "rd-qb", closeReader) };
        return v_flex().id(eid).gap(4).pt(4).border_t(1).border_color(t.border)
          .child(h_flex().gap(6).items_center().min_w(0)
            .child(this.title(t, `${eid}-title`, e.name, 320, entryTitle(e)))
            .when(Boolean(e.where), (el) => el.child(this.chip(t, `${eid}-where`, `asked from ${e.where}`, t.dim))))
          .child(this.body(t, `${eid}-pv`, repairCut(entryPreview(e)), known, 11.5, `${entryTitle(e)} · thread`, thread, { acts, always: true }))
          .when(e.draft.length > 0, (el) => el.child(this.drafts(t, eid, e.draft)))
          .child(editing ? this.editor(t, e.key, e.draft.length > 0)
            : h_flex().gap(6).items_center()
              .child(this.btn(t, `${eid}-more`, askLabel, (cx) => this.openEditor(e.key, e.name, cx), { disabled: Boolean(this.busy) }))
              .when(Boolean(subtaskId(e.name)), (el) => el.child(this.detailsBtn(t, eid, e.name)))
              // The batch's own buttons sit at the foot of the card, beside the last entry's Ask more.
              .when(k === last, (el) => el.child(div().flex_1()).children(batchBtns)))
          .when(editing && k === last && batchBtns.length > 0, (el) => el.child(h_flex().gap(6).items_center().child(div().flex_1()).children(batchBtns)));
      }))
      .when(last < 0 && batchBtns.length > 0, (el) => el.child(h_flex().gap(6).items_center().child(div().flex_1()).children(batchBtns)));
  }

  // Sort: the board's order → oldest first → newest first, in every column; remembered on this computer.
  sortButton(t) {
    const cur = SORTS.find((x) => x.key === this.sort) ?? SORTS[0];
    return this.btn(t, "sort", cur.label, (cx) => {
      this.sort = nextSort(this.sort);
      try { localStorage.setItem("sort", JSON.stringify(this.sort)); } catch {}
      cx.notify();
    }, { primary: this.sort !== null, tip: cur.tip });
  }

  // A column's cards, the first CAP unless you asked for all, then a "Show all (N more)" button.
  cards(t, key, list, render) {
    const { shown, hidden } = capped(list, this.showAll[key]);
    return [...shown.map(render), ...(hidden ? [h_flex().id(`all-${key}`).child(this.btn(t, `all-${key}-btn`, `Show all (${hidden} more)`,
      (cx) => { this.showAll = { ...this.showAll, [key]: true }; cx.notify(); }, { tip: "The board draws the first cards of a column; this draws the rest" }))] : [])];
  }

  column(t, id, title, count, color, children, { width, empty = "Nothing here" } = {}) {
    return v_flex().id(`col-${id}`).when(Boolean(width), (el) => el.w(width).flex_none()).when(!width, (el) => el.flex_1()).min_w(0).min_h(0)
      .rounded(10).bg(t.chrome).border(1).border_color(t.border)
      .child(h_flex().h(36).flex_none().px(12).gap(8).items_center().border_b(2).border_color(color)
        .child(div().size(8).rounded(4).flex_none().bg(color))
        .child(div().font_semibold().text_color(t.foreground).child(title))
        .child(div().text_size(12).text_color(t.dim).child(String(count))))
      .child(v_flex().id(`col-body-${id}`).flex_1().min_h(0).p(8).gap(8).overflow_y_scrollbar()
        .when(children.length === 0, (el) => el.child(div().p(4).text_size(12).text_color(t.dim).child(empty)))
        .children(children));
  }

  // The task drop-list: All, each task with its card count, No task.
  taskPicker(t, d) {
    const { tasks, none, all } = taskOptions(d);
    const f = this.taskFilter;
    const trigger = h_flex().id("task").flex_none().max_w(240).h(28).px(8).gap(6).items_center().rounded(7).border(1).border_color(f !== null ? t.accent : t.border).bg(t.chrome)
      .text_size(12).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip("Show one task's cards. The numbers: its cards in Needs you + Reviews")
      .on_click((_e, cx) => { this.taskMenu = !this.taskMenu; cx.notify(); })
      .child(div().flex_none().text_color(t.dim).child("Task"))
      .child(div().min_w(0).truncate().text_color(t.foreground).child(f === null ? "All" : f === NO_TASK ? "No task" : f))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).flex_none().text_color(t.dim));
    const option = (id, value, label, n) => h_flex().id(`task-opt-${id}`).flex_none().h(MENU_ROW).px(8).gap(8).items_center().rounded(5).cursor_pointer()
      .when(f === value, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); this.setTaskFilter(value, cx); })
      .child(div().flex_1().min_w(0).truncate().text_color(value === null || value === NO_TASK ? t.dim : t.foreground).child(label))
      .child(div().flex_none().text_color(t.dim).child(String(n)));
    const rows = tasks.length + 2;
    const menu = v_flex().id("task-list").w(280).h(menuHeight(rows)).overflow_y_scrollbar().p(4).gap(1).rounded(8).bg(t.popover ?? t.surface).border(1).border_color(t.border).shadow_lg().text_size(12)
      .child(option("all", null, "All tasks", all))
      .children(tasks.map(([k, n], i) => option(i, k, k, n)))
      .child(option("none", NO_TASK, "No task", none));
    return Popup.new("task-pop", trigger).flex_none().anchor("top_left").when(this.taskMenu, (el) => el.content(menu));
  }

  openMessage(cx) {
    this.message = { task: messageTask(this.taskFilter) };
    this.taskMenu = false;
    this.showDrafts = false;
    this.messageText.set_value("");
    this.messageText.focus();
    cx.notify();
  }

  // The Message dialog: a note to the manager now (`tell`), "for <task>: " in front; a task is required.
  messageDialog(t, d) {
    const m = this.message;
    const close = (cx) => { this.message = null; this.focus.focus(); cx.notify(); };
    const pick = (id, value, label) => div().id(`msg-t-${id}`).flex_none().px(8).py(2).rounded(5).text_size(11.5).cursor_pointer().border(1)
      .border_color(m.task === value ? t.accent : t.border).bg(m.task === value ? t.selected : t.chrome)
      .text_color(value === null ? t.dim : t.foreground).hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); this.message = { task: value }; cx.notify(); })
      .child(label);
    const tasks = taskOptions(d).tasks.map(([k]) => k);
    if (m.task && !tasks.includes(m.task)) tasks.unshift(m.task);
    const send = (cx) => {
      if (!m.task) return notify({ title: "Pick a task", body: "A message becomes a new subtask of the task it is for", level: "warning", timeout: 4000 });
      const text = messageText(m.task, this.messageText.value());
      if (!text) return;
      this.act("tell", ["tell", text], cx, () => { this.message = null; this.messageText.set_value(""); return "Sent to the manager"; });
    };
    const mgr = d?.manager?.address;
    const panel = v_flex().id("message").w(620).h(400).max_h_full().min_h(0).rounded(10).bg(t.popover ?? t.surface).border(1).border_color(t.border).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().h(44).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Message to the manager"))
        .when(Boolean(mgr), (el) => el.child(div().text_size(12).text_color(t.dim).child(mgr)))
        .child(div().flex_1())
        .child(div().id("msg-close").p(4).rounded(4).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close (Esc)").on_click((_e, cx) => close(cx)).child(svg("mods/workspace-chrome/x.svg").size(14))))
      .child(v_flex().id("msg-body").flex_1().min_h(0).p(16).gap(10).overflow_y_scrollbar()
        .child(h_flex().flex_wrap().gap(4).items_center()
          .child(div().flex_none().pr(4).text_size(11.5).text_color(t.dim).child("For"))
          .children(tasks.map((k, i) => pick(i, k, k))))
        .child(Textarea.new(this.messageText).w_full().flex_none().text_size(12.5).rounded(6).border(1).border_color(t.accent).bg(t.chrome).p(8))
        .child(div().text_size(11).text_color(t.dim).whitespace_normal()
          .child(m.task ? `Goes as "for ${m.task}: …", now: the manager files it as a new subtask of ${m.task}. One message per subtask.` : "Pick the task it is for: the manager files a message as a new subtask of that task.")))
      .child(h_flex().h(48).flex_none().px(16).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1())
        .child(this.btn(t, "msg-cancel", "Cancel", (cx) => close(cx)))
        .child(this.btn(t, "msg-send", this.busy === "tell" ? "Sending…" : "Send", (cx) => send(cx), { primary: true, disabled: Boolean(this.busy) || !m.task, tip: m.task ? undefined : "Pick a task first" })));
    return div().id("message-backdrop").absolute().inset_0()
      // Wheel events otherwise also reach the board under the dialog and scroll its columns.
      .on_scroll_wheel((_e, cx) => cx.stop_propagation()).flex().items_center().justify_center().p(40).bg("#00000099")
      .on_click((_e, cx) => close(cx))
      .child(panel);
  }

  // The Drafts dialog: every saved note by card; edit, delete, send one card's or all.
  draftsDialog(t, d) {
    const groups = draftGroups(d?.draft);
    const n = d?.draft?.length ?? 0;
    const note = (g, x) => {
      const editing = this.draftEdit === x.nid;
      return v_flex().id(`dd-n-${x.nid}`).gap(4).px(8).py(6).rounded(6).bg(t.chrome).border(1).border_color(editing ? t.accent : t.border)
        .when(!editing, (el) => el.child(h_flex().gap(8).items_start()
          .child(div().flex_1().min_w(0).whitespace_normal().text_size(12).text_color(t.foreground).child(x.text))
          .when(Boolean(x.at), (el) => el.child(div().flex_none().text_size(10.5).text_color(t.dim).child(x.at)))
          .child(div().id(`dd-e-${x.nid}`).flex_none().p(2).rounded(4).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("Edit").on_click((_e, cx) => { cx.stop_propagation(); this.draftEdit = x.nid; this.draftText.set_value(x.text); this.draftText.focus(); cx.notify(); })
            .child("✎"))
          .child(div().id(`dd-x-${x.nid}`).flex_none().p(2).rounded(4).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.blocked))
            .tooltip("Delete").on_click((_e, cx) => { cx.stop_propagation(); this.act(`del-${x.nid}`, ["draft", "del", x.nid], cx); })
            .child(svg("mods/workspace-chrome/x.svg").size(11)))))
        .when(editing, (el) => el
          .child(Textarea.new(this.draftText).w_full().text_size(12).rounded(6).border(1).border_color(t.border).bg(t.surface).p(6))
          .child(h_flex().gap(6)
            .child(this.btn(t, `dd-save-${x.nid}`, this.busy === `edit-${x.nid}` ? "Saving…" : "Save", (cx) => {
              const text = this.draftText.value();
              if (text.trim()) this.act(`edit-${x.nid}`, ["draft", "edit", x.nid, text], cx, () => "Draft changed");
            }, { primary: true, disabled: Boolean(this.busy) }))
            .child(this.btn(t, `dd-cancel-${x.nid}`, "Cancel", (cx) => { this.draftEdit = null; cx.notify(); }))));
    };
    const panel = v_flex().id("drafts").w(760).h(640).max_h_full().min_h(0).rounded(10).bg(t.popover ?? t.surface).border(1).border_color(t.border).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().h(44).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child(`Drafts to send`))
        .child(div().text_size(12).text_color(t.dim).child(`${n} note${n === 1 ? "" : "s"} on ${groups.length} card${groups.length === 1 ? "" : "s"}`))
        .child(div().flex_1())
        .child(div().id("dd-close").p(4).rounded(4).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("Close (Esc)").on_click((_e, cx) => { this.showDrafts = false; this.draftEdit = null; cx.notify(); })
          .child(svg("mods/workspace-chrome/x.svg").size(14))))
      .child(v_flex().id("dd-body").flex_1().min_h(0).p(12).gap(12).overflow_y_scrollbar()
        .when(groups.length === 0, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child("No drafts. Save draft under a card's answer box adds one.")))
        .children(groups.map((g, i) => v_flex().id(`dd-g-${i}`).gap(6)
          .child(h_flex().gap(8).items_center().min_w(0)
            .child(this.title(t, `dd-t-${i}`, g.title, 360))
            .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(g.where))
            .child(this.btn(t, `dd-send-${i}`, this.busy === g.qkey ? "Sending…" : `Send this card (${g.notes.length})`, (cx) =>
              this.act(g.qkey, ["answer", g.qkey], cx, (r) => `Sent ${r.sent ?? g.notes.length} note(s)${r.pinged === false ? " (manager not pinged)" : ""}`),
              { disabled: Boolean(this.busy), tip: "Send only this card's notes now" })))
          .when(Boolean(g.excerpt), (el) => el.child(this.body(t, `dd-x-${i}`, g.excerpt, [], 11, g.title)))
          .children(g.notes.map((x) => note(g, x))))))
      .child(h_flex().h(48).flex_none().px(16).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().text_size(11).text_color(t.dim).child("Send all sends every note as one batch."))
        .child(this.btn(t, "dd-close2", "Close", (cx) => { this.showDrafts = false; this.draftEdit = null; cx.notify(); }))
        .child(this.btn(t, "dd-send-all", this.busy === "send" ? "Sending…" : `Send all (${n})`, (cx) =>
          this.act("send", ["send"], cx, (r) => `Sent ${r.sent} note(s)`), { primary: true, disabled: Boolean(this.busy) || n === 0 })));
    return div().id("drafts-backdrop").absolute().inset_0()
      // Wheel events otherwise also reach the board under the dialog and scroll its columns.
      .on_scroll_wheel((_e, cx) => cx.stop_propagation()).flex().items_center().justify_center().p(40).bg("#00000099")
      .on_click((_e, cx) => { this.showDrafts = false; this.draftEdit = null; cx.notify(); })
      .child(panel);
  }

  // The Harness view: every subtask per task, by who it waits on. A count shows its IDs (each opens
  // Details); a task name filters the board to that task.
  statsDialog(t, d) {
    const { rows, total } = statsTable(d);
    const colors = { human: t.blocked, review: t.working, progress: t.ansi2 ?? t.accent, blocked: t.ansi3 ?? t.blocked, closed: t.dim };
    const close = (cx) => { this.showStats = false; this.statsOpen = null; cx.notify(); };
    const W = 92;
    const cell = (id, n, color, onClick, tip) => div().id(id).flex_none().w(W).px(6).py(2).rounded(4).text_size(12.5)
      .text_color(n ? color : t.dim).when(n > 0, (el) => el.font_semibold())
      .when(Boolean(onClick) && n > 0, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .child(n ? String(n) : "·");
    const head = h_flex().flex_none().px(8).py(4).gap(0).items_center().border_b(1).border_color(t.border)
      .child(div().flex_1().min_w(0).text_size(11).text_color(t.dim).child("Task"))
      .children(STAT_COLUMNS.map((c) => div().id(`st-h-${c.key}`).flex_none().w(W).px(6).text_size(11).font_semibold().text_color(colors[c.key]).tooltip(c.tip).child(c.label)));
    const row = (r, i) => {
      const open = this.statsOpen?.task === r.task ? this.statsOpen.key : null;
      return v_flex().id(`st-r-${i}`).flex_none().px(8).py(3).rounded(6).when(i % 2 === 1, (el) => el.bg(t.chrome))
        .child(h_flex().items_center()
          .child(div().id(`st-t-${i}`).flex_1().min_w(0).truncate().text_size(12.5).text_color(r.open ? t.foreground : t.dim).cursor_pointer()
            .hover((st) => st.text_color(t.accent)).tooltip(`Show only ${r.task} on the board`)
            .on_click((_e, cx) => { this.setTaskFilter(r.task, cx); close(cx); })
            .child(r.task))
          .children(STAT_COLUMNS.map((c) => cell(`st-c-${i}-${c.key}`, r.n[c.key], colors[c.key],
            (cx) => { this.statsOpen = open === c.key ? null : { task: r.task, key: c.key }; cx.notify(); },
            r.n[c.key] ? r.ids[c.key].join(", ") : undefined))))
        .when(Boolean(open), (el) => el.child(h_flex().flex_wrap().gap(4).pt(4).pb(2)
          .child(div().text_size(10.5).text_color(t.dim).child(`${STAT_COLUMNS.find((c) => c.key === open).label}:`))
          .children(r.ids[open].map((sid) => div().id(`st-id-${sid}`).px(6).py(1).rounded(4).border(1).border_color(t.border).text_size(11)
            .text_color(colors[open]).cursor_pointer().hover((st) => st.bg(t.hover)).tooltip("Details")
            .on_click((_e, cx) => { cx.stop_propagation(); this.details(sid, cx); })
            .child(sid)))));
    };
    const openN = total.human + total.review + total.progress + total.blocked;
    const panel = v_flex().id("stats").w(720).max_h_full().min_h(0).rounded(10).bg(t.popover ?? t.surface).border(1).border_color(t.border).shadow_lg()
      .on_click((_e, cx) => cx.stop_propagation())
      .child(h_flex().h(44).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Harness"))
        .child(div().text_size(12).text_color(t.dim).child(`${openN} open, ${total.closed} done · ${rows.length} task${rows.length === 1 ? "" : "s"}`))
        .child(div().flex_1())
        .child(div().id("st-close").p(4).rounded(4).text_color(t.dim).cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground))
          .tooltip("Close (Esc)").on_click((_e, cx) => close(cx))
          .child(svg("mods/workspace-chrome/x.svg").size(14))))
      .child(v_flex().id("st-body").flex_1().min_h(0).p(8).overflow_y_scrollbar()
        .when(rows.length === 0, (el) => el.child(div().p(8).text_size(12).text_color(t.dim).child(d?.stats ? "No subtasks" : "This board has no stats: update hboard.py")))
        .when(rows.length > 0, (el) => el.child(head).children(rows.map(row))
          .child(h_flex().flex_none().px(8).py(4).items_center().border_t(1).border_color(t.border)
            .child(div().flex_1().text_size(12).font_semibold().text_color(t.foreground).child("Total"))
            .children(STAT_COLUMNS.map((c) => cell(`st-tot-${c.key}`, total[c.key], colors[c.key]))))));
    return div().id("stats-backdrop").absolute().inset_0()
      // Wheel events otherwise also reach the board under the dialog and scroll its columns.
      .on_scroll_wheel((_e, cx) => cx.stop_propagation()).flex().items_center().justify_center().p(40).bg("#00000099")
      .on_click((_e, cx) => close(cx))
      .child(panel);
  }

  setup(t) {
    const mono = (text) => div().px(10).py(6).rounded(6).bg(t.chrome).font_family("monospace").text_size(12).text_color(t.foreground).child(text);
    const line = (text) => div().text_size(12).text_color(t.dim).whitespace_normal().child(text);
    return v_flex().id("setup").flex_1().min_h(0).overflow_y_scrollbar().items_center().p(24).child(v_flex().max_w(760).gap(10)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("No board script configured"))
      .child(line(`The config file is absent (or names no "command"): ${appHome()}/${CONFIG_PATH}`))
      .child(line("Create it with the command that prints your board. To try the page with made-up data:"))
      .child(mono(`{ "command": "python3 ${appHome()}/mods/harness-overview/example/board.py", "every": 120 }`))
      .child(line('Optional "on": a machine to run the command on. Optional "open": "dialog" (default) or "docked" (⌘⇧H shows the Harness board tab over the main area of "docked_layout", default agent-deck; Undock shows the Terminals tab, or switches to "layout" when that differs); the Dock / Undock buttons set it. Edits are read the next time the page opens or refreshes.'))
      .child(div().pt(6).text_size(13).font_semibold().text_color(t.foreground).child("What the script delivers"))
      .child(line("`<command> json` prints one JSON object (exit 0) with:"))
      .child(mono('{ "ok": true, "at": ISO time, "source": text, "manager": {address, status},\n  "sections": [{ "column": "Urgent" | "Decide" | "Ready to merge" | "On review" | "FYI", "items": [card] }],\n  "tasks": [{ task, title, state, column: "Active" | "Waiting on you" | "Blocked" | "Closed", sessions, last, block?: {reason, since, by, pending} }],\n  "batches": [{ sent, status: "waiting" | "answered" | "ok-sent" | "accepted", entries: [{ key, name, where, questions, answers, draft }] }],\n  "blocked": [{ address, task }], "draft": [note],\n  "stats": [{ task, human, review, progress, blocked, closed }] (lists of subtask IDs) }'))
      .child(line('card: { qkey, id, column, group, text (markdown), age, due, rec, tasks: [..], sessions: [{address, status}], links: [url], question, draft: [{nid, text}] }'))
      .child(line('The buttons run `<command> answer KEY [TEXT]` (send now), `draft add KEY TEXT`, `draft edit NID TEXT`, `draft del NID`, `send` (every draft), `ok SENT`, `close ID REASON` (OK on a subtask), `tell TEXT` (the Message button), `block ID REASON` and `unblock ID`, each printing { "ok": true | false, "error": … }.'))
      .child(line(`Full description: ${appHome()}/mods/harness-overview/README.md`)));
  }

  render(cx) {
    const t = theme();
    const mode = boardMode(props());
    this.syncDocked(mode, cx);
    if (mode === "reader") return this.readerTab(t, cx);
    const d = this.config === null ? null : this.data; // no config: no stale board either
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    const keep = (x) => keepTask(this.taskFilter, x) && matches(words, x);
    const c = columns(d ?? {}, keep, this.sort);
    this.view = d;
    const known = knownSessions(d);
    const blockedHere = c.blocked.filter((b) => keepTask(this.taskFilter, b) && matches(words, { ...b, tasks: [b.task], sessions: [b] }));
    const draftN = d?.draft?.length ?? 0;
    const mgr = d?.manager;

    const header = h_flex().h(44).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Harness"))
      .when(Boolean(mgr), (el) => el.child(this.sessionChip(t, "mgr", { address: mgr.address, status: mgr.status }))
        .child(this.btn(t, "msg-btn", "Message", (cx) => this.openMessage(cx), { disabled: Boolean(this.busy), tip: "Write to the manager now; the task you pick goes in front" })))
      .when(Boolean(d), (el) => el.child(div().flex_shrink_1().min_w(0).truncate().text_size(11).text_color(t.dim)
        .tooltip(`${d.source} (${d.target}) · last commit: ${d.commit?.subject ?? ""}${d.commit?.dirty ? ` + ${d.commit.dirty} uncommitted` : ""}`)
        .child(`${d.source} · commit ${d.commit?.age ?? "?"} ago · read ${ago(d.at)}`)))
      .when(Boolean(this.error), (el) => el.child(div().id("err").flex_shrink_1().min_w(0).truncate().text_size(11).text_color(t.blocked).tooltip(`${this.error}\n\nClick to copy`)
        .cursor_pointer().on_click((_e, cx) => this.copyError(this.error, cx))
        .child(d ? `refresh failed: ${this.error} (showing the last board)` : this.error)))
      .child(h_flex().id("filter").flex_none().w(260).h(28).px(8).gap(6).items_center().rounded(7).border(1).border_color(words.length ? t.accent : t.border).bg(t.chrome)
        .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
        .child(Input.new(this.input).flex_1().h_full().text_size(12).text_color(t.foreground)))
      .when(Boolean(d), (el) => el.child(this.taskPicker(t, d)))
      .when(Boolean(d), (el) => el.child(this.sortButton(t)))
      .child(div().flex_1())
      .when(Boolean(d), (el) => el.child(this.btn(t, "stats-btn", "Harness", (cx) => { this.showStats = true; this.taskMenu = false; cx.notify(); },
        { tip: "Subtasks per task: for you, on review, in progress, blocked, done" })))
      .when(Boolean(d), (el) => el.child(this.btn(t, "drafts-btn", `Drafts (${draftN})`, (cx) => { this.showDrafts = true; this.taskMenu = false; cx.notify(); },
        { primary: draftN > 0, tip: "See, edit and send your saved drafts" })))
      .when(Boolean(this.config), (el) => el.child(this.btn(t, "refresh", this.loading ? "Reading…" : "Refresh", (cx) => this.load(cx), { disabled: this.loading })))
      .when(Boolean(this.config), (el) => el.child(mode === "dialog"
        ? this.btn(t, "dock", "Dock", (cx) => this.place("dock", cx), { tip: `Show the board as a tab of the ${this.config.dockedLayout} layout from now on (config.json "open": "docked")` })
        : this.btn(t, "undock", "Undock", (cx) => this.place("undock", cx), { tip: `Back to ${this.config.layout}; ⌘⇧H opens the board as a dialog again (config.json "open": "dialog")` })))
      .when(mode === "dialog", (el) => el.child(div().id("close").p(4).rounded(4).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Close (Esc)").on_click(() => this.dismiss()).child(svg("mods/workspace-chrome/x.svg").size(14))));

    const root = v_flex().relative().size_full().min_h(0).bg(t.background ?? t.chrome)
      // Esc in a dialog overlay is Herdr's `overlay.close`, a key binding that runs before key
      // handlers, so the page takes that action itself and closes the innermost thing first.
      // Tracking its own focus keeps the keyboard inside the page after a click on it.
      .track_focus(this.focus)
      .on_action("overlay.close", (_e, cx) => this.escape(cx))
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        this.escape(cx);
        cx.stop_propagation();
      })
      .child(header);
    if (this.config === null) return root.child(this.setup(t));
    if (!d) return root.child(div().p(24).text_color(t.dim).child(this.loading || this.config === undefined ? "Reading the harness…" : "No data"));

    const blockedRow = blockedHere.length === 0 ? [] : [v_flex().id("blocked").flex_none().gap(8).px(8).py(6).rounded(8).border(1).border_color(t.blocked).bg(t.blocked + "14")
      .child(div().text_size(11).font_semibold().text_color(t.blocked).child(`Sessions on a dialog ${blockedHere.length}`))
      .children(blockedHere.map((b) => {
        const key = sessionKey(b);
        const open = this.editingOnCard(key);
        const notes = notesFor(d.draft, key);
        const acts = { ask: { key, label: "Ask", title: b.address } };
        return v_flex().id(`bl-${b.address}`).gap(4)
          .child(h_flex().gap(4).items_center()
            .child(this.sessionChip(t, `bl-s-${b.address}`, { address: b.address, status: "blocked" }))
            .when(Boolean(b.task), (el) => el.child(this.chip(t, `bl-t-${b.address}`, b.task, t.accent)))
            .child(div().flex_1())
            .when(!open && notes.length === 0, (el) => el.child(this.btn(t, `bl-ask-${b.address}`, "Ask", (cx) => this.openEditor(key, b.address, cx),
              { disabled: Boolean(this.busy), tip: "Ask the manager about this session" }))))
          // Why it is blocked: its tab, what the dialog asks, its own harness notes.
          .when(Boolean(b.title), (el) => el.child(div().text_size(11.5).font_semibold().text_color(t.foreground).truncate().child(b.title)))
          .when(Boolean(b.kind || b.since || b.harness?.state), (el) => el.child(h_flex().flex_wrap().gap(4)
            .when(Boolean(b.kind), (el) => el.child(this.chip(t, `bl-k-${b.address}`, b.kind, t.blocked)))
            .when(Boolean(b.since), (el) => el.child(this.chip(t, `bl-a-${b.address}`, `asked ${ago(b.since)}`, t.dim, b.since)))
            .when(Boolean(b.harness?.state), (el) => el.child(this.chip(t, `bl-h-${b.address}`, `h.state ${b.harness.state}`, t.working)))))
          .when(Boolean(b.question), (el) => el.child(this.body(t, `bl-q-${b.address}`, b.question, known, 11.5, `${b.address} · ${b.title ?? "question"}`, null, { acts })))
          .when(Boolean(b.harness?.ask), (el) => el.child(this.body(t, `bl-ask-txt-${b.address}`, `ask: ${b.harness.ask}`, known, 11, `${b.address} · ask`, null, { acts })))
          .when(Boolean(b.harness?.next), (el) => el.child(div().text_color(t.dim).child(this.body(t, `bl-n-${b.address}`, `next: ${b.harness.next}`, known, 11, `${b.address} · next`, null, { acts }))))
          .when((b.cards ?? []).length > 0, (el) => el.child(h_flex().flex_wrap().gap(4).items_center()
            .child(div().text_size(10.5).text_color(t.dim).child("on the board:"))
            .children([...b.cards.reduce((m, q) => m.set(q.split("|")[0], (m.get(q.split("|")[0]) ?? 0) + 1), new Map())].map(([col, n], k) => div().id(`bl-c-${b.address}-${k}`).px(5).py(1).rounded(4).border(1).border_color(t.border).text_size(10.5)
              .text_color(t.accent).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip("Show the cards that name this session")
              .on_click((_e, cx) => { cx.stop_propagation(); this.query = b.address; this.input.set_value(b.address); cx.notify(); })
              .child(n > 1 ? `${col} ×${n}` : col)))))
          .when(open || notes.length > 0, (el) => el.child(this.askRow(t, `bl-${b.address}`, key, "Ask", b.address)));
      }))];
    // Cards you asked or answered about: they wait on the harness now. No Questions column: the card
    // carries the conversation; only a message for a new subtask (no ID yet) is a thread of its own here.
    const acks = splitAcks(c.answered, this.acks);
    const threads = [...acks.open, ...c.waiting];
    const nAsked = c.asked.length + threads.length;
    const askedRow = nAsked === 0 ? [] : [v_flex().id("asked").flex_none().gap(8)
      .child(div().px(2).text_size(11).font_semibold().text_color(t.dim).child(`Waiting harness ${nAsked}`))
      .children(this.cards(t, "asked", c.asked, (i) => this.card(t, i)))
      .children(threads.map((b) => this.batchCard(t, b, known)))];
    // FYI and ACKs fold away; a search that matches cards in them unrolls them (folded).
    const ackFold = folded("ACKs", this.showAcks, words.length > 0, acks.acked.length);
    const fyiFold = folded("FYI", this.showFyi, words.length > 0, c.fyi.length + c.closed.length);
    const closedFold = folded("Closed", this.showClosed, words.length > 0, c.closed.length);
    const closedToggle = this.btn(t, "closed", closedFold.label, (cx) => { this.showClosed = !this.showClosed; cx.notify(); },
      { disabled: closedFold.locked, tip: closedFold.locked ? "Shown while your search matches them" : "Done and closed subtasks: press one for Details" });
    const closedRows = c.closed.length === 0 ? [] : [h_flex().id("closed-row").child(closedToggle),
      ...(closedFold.show ? this.cards(t, "closed", c.closed, (x) => this.closedRow(t, x)) : [])];
    const ackToggle = this.btn(t, "acks", ackFold.label, (cx) => { this.showAcks = !this.showAcks; cx.notify(); },
      { disabled: ackFold.locked, tip: ackFold.locked ? "Shown while your search matches them" : "Answers you ACKed: read, nothing sent" });
    const fyiToggle = this.btn(t, "fyi", fyiFold.label, (cx) => { this.showFyi = !this.showFyi; cx.notify(); },
      { disabled: fyiFold.locked, tip: fyiFold.locked ? "Shown while your search matches them" : undefined });

    return root.child(h_flex().id("body").flex_1().min_h(0).p(12).gap(10).items_stretch()
      .child(this.column(t, "needs", "Needs you", c.needs.length, t.blocked, this.cards(t, "needs", c.needs, (i) => this.card(t, i))))
      .child(this.column(t, "reviews", "Reviews", c.reviews.length, t.working, this.cards(t, "reviews", c.reviews, (i) => this.card(t, i))))
      .child(this.column(t, "progress", "In progress", c.tasks.length + nAsked, t.ansi2 ?? t.accent,
        [...blockedRow, ...askedRow, ...this.cards(t, "progress", c.tasks, (x) => this.taskCard(t, x)), h_flex().id("fyi-row").child(fyiToggle), ...(fyiFold.show ? [...this.cards(t, "fyi", c.fyi, (i) => this.card(t, i)), ...closedRows] : []),
          ...(acks.acked.length ? [h_flex().id("acks-row").child(ackToggle), ...(ackFold.show ? acks.acked.map((b) => this.batchCard(t, b, known, true)) : [])] : [])]))
      .child(this.column(t, "parked", "Blocked", c.parked.length, t.ansi3 ?? t.blocked, this.cards(t, "parked", c.parked, (x) => this.parkedCard(t, x)),
        { empty: "Nothing blocked" })))
      .when(this.showDrafts, (el) => el.child(this.draftsDialog(t, d)))
      .when(this.showStats, (el) => el.child(this.statsDialog(t, d)))
      .when(Boolean(this.message), (el) => el.child(this.messageDialog(t, d)))
      .when(Boolean(this.reader), (el) => el.child(this.readerDialog(t)));
  }
}
