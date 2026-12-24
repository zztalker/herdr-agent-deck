# harness-overview

A full-window board for the work your agents do: what needs you, what is on review, tasks in progress, what you blocked, sessions waiting on a dialog, and your questions with their answers. You answer a card from the board: **Send** sends it now, **Save draft** keeps it to send later. **Message**, beside the manager in the header, writes to the manager: a new subtask of a task you pick.

The data comes from a script of yours. Herdr only shows it and runs the script's commands when you press a button. Open it with `⌘⇧H` or the board icon beside the Overview icon at the foot of the Agents column.

## Set it up

Name the script in `~/.config/herdr-app/data/harness-overview/config.json`. That's outside `layouts/` and `mods/`, so the setting never travels with them:

```json
{ "command": "python3 ~/path/to/board.py", "every": 120 }
```

- `command`: run through `sh -c`, so `~` and `PATH` work. Arguments are added as separate words and never re-read by the shell.
- `every`: seconds between refreshes while the page is open (default 120, at least 30). It also refreshes after every button and on **Refresh**. The timed refresh waits while you type an answer or a message, or read a text in the reader, so your place in it stays put, and runs once you close it.
- `on` (optional): a machine name from `hc machine ls` to run the command on.
- `open` (optional): where ⌘⇧H shows the board. `"dialog"` (default) opens it over everything. `"docked"` selects the **Harness board** tab over the main area and closes the dialog. The tab is in `agent-deck`, or in the layout named by `docked_layout`, which ⌘⇧H switches to first. **Dock** in the dialog and **Undock** in the tab write this field for you and move there. Undock shows the **Terminals** tab, or switches to `layout` when that is a different layout, and opens the dialog. The commands `harness-overview.dock` and `.undock` do the same, so keys can be bound to them.

Without the file, or without `command`, the page says the config is absent, shows this format, and runs nothing.

To try the page with made-up data, point it at the example: `{ "command": "python3 ~/.config/herdr-app/mods/harness-overview/example/board.py" }`. Its buttons work: it keeps drafts and sent questions in `~/.cache/harness-overview-example.json`.

## What the script delivers

Every command prints **one JSON object** on stdout. `"ok": false` with an `"error"` (and exit 1) is shown as an error; the page keeps the last board it had.

### `<command> json`: the board

```json
{
  "ok": true,
  "at": "2026-01-05T10:00:00+00:00",
  "source": "where the data came from (shown in the header)",
  "manager": { "address": "t1", "status": "idle" },
  "commit": { "age": "1h", "subject": "last change", "dirty": 0 },
  "sections": [ { "column": "Decide", "title": "Decisions needed", "items": [ card ] } ],
  "tasks": [ task ],
  "batches": [ batch ],
  "blocked": [ { "address": "vm/t3", "task": "release" } ],
  "draft": [ note ]
}
```

Only `ok` is required; a missing part shows as empty. `manager` and `commit` are optional header details.

**Columns.** A section's `column` picks where its cards go:

| `column` | Shown in |
| --- | --- |
| `Urgent`, then `Decide` | **Needs you** (Urgent cards get a red border) |
| `Ready to merge`, then `On review` | **Reviews** |
| `FYI` | **In progress**, behind the FYI toggle (a search that matches FYI cards shows them) |
| anything else | not shown |

**Closed.** `tasks` rows with `"column": "Closed"` (done and closed subtasks) are a one-line list behind a `Closed (N)` toggle at the foot of the FYI cards, newest `updated` first. A row, or its **Details**, opens that subtask's Details. The FYI count includes them, and a search that matches them unrolls both toggles.

A Needs-you or Reviews card with a `question` status other than `answered` (you asked about it, or sent your OK) waits on the harness, not on you: it shows under **In progress**, **Waiting harness**, until the script drops it or changes its status. An `answered` card stays in its column: the answer is yours to read.

**card:**

| Field | Meaning |
| --- | --- |
| `qkey` | Unique key; the buttons pass it back as `KEY`. |
| `id`, `group` | Title line: the id, else the first bold or link text in `text`, else the group, else the column; the group dimmed beside it. |
| `text` | Markdown, shown as such. Links, bare URLs (named as people name them: `app!183`, `tool#12`, `app job 4506831`, `ABC-123`, else host/…/last part) and the card's session addresses are clickable, here, in the reader and in the Details tab. A web link, ⌘-clicked (Ctrl-clicked off macOS), opens Herdr's link-actions menu (Open / Copy / Show), as in a terminal; a plain click on it does nothing, so text can be selected (a session goes to it; so does `tN` or `other-name/tN` when exactly one listed session ends in `/tN`). Cut at about 140 visible characters so cards stay small; "more" opens the whole text, formatted, in a reader window (see **Reader** below). |
| `age`, `due`, `rec` | Optional: "16h" at the right, a `due 2026-01-07` chip, a `★ recommendation` line. |
| `tasks` | Task names, as chips. |
| `sessions` | `[{ "address": "vm/t2", "status": "blocked" }]`: chips colored by status; a running one (status set) is a button that goes to that session. |
| `links` | URLs, opened in the browser; shown as chips only when the text doesn't already contain them. |
| `question` | Status of a question you sent about it: `waiting`, `answered`, `ok-sent`, `accepted`. |
| `ok` | Optional: with `question` `answered`, on a thread card that names no subtask, an **OK** button (on the card and in its reader) that runs `ok <ok>` on its second press: the first turns it into **Accept answer?** and **Cancel** (Esc cancels too). |

**OK on a subtask** (any card or In-progress card whose `id` is a subtask ID; in the reader too) closes it. A subtask is closed only this way. OK opens a box asking **why it is done**, then **Close <ID>** runs `close ID REASON`, and Cancel or Esc drops it. The script writes `inbox/<task>@<ID>@done.txt`, and the manager sets the subtask done with your reason. Without a reason nothing is sent.
| `draft` | Your saved notes on it: `[{ "nid": "…", "text": "…" }]`, each with ✕. |

**task** (In progress; `Waiting on you` first, `Closed` left out): `task`, `title`, `state`, `column` (`Active`, `Waiting on you`, `Blocked`, `Closed`), `sessions` (as on cards), `last` (latest log line). Optional: `id` (a subtask's id: the card is named by it, so a task can have several cards, one per subtask; the Task filter still goes by `task`) and `key` (what its **Ask** button passes as `KEY`).

**batch** (there is no Questions column: a conversation about a card belongs on that card, with its `question` status, and shows under In progress while it waits on the harness. A batch the script still sends, such as a message for a new subtask that has no ID yet, shows as a thread card under In progress, **Waiting harness**; `answered` ones have **ACK** and **OK**, `accepted` is left out): `sent` (its id), `status`, `entries`: `[{ "key", "name", "where", "quote", "questions": [text], "answers": [{ "head", "body" }], "draft": [note] }]`. Each entry stays small: its `name` as its title (a URL reads as `app!183` and opens on click), an `asked from <where>` chip, and one short line: the newest answer, else the newest question. Its one "more" opens the whole thread in the reader: every entry with the same `name` across the batches, newest first, under what it was asked from and about (its `quote`: the item as it read when asked). Within a batch, questions and answers are one timeline by the date each starts with (an answer's `head`), newest first, so an answer sits above the question it answers. An entry with answers has **Ask more**, which uses its `key` as `KEY`.

**Blocked column** (right of In progress): the tasks with `"column": "Blocked"`, oldest block first. Each card also carries `block`: `{ "reason" (what it waits for), "since", "by" ("user" or "agent"), "pending" ("block", "unblock" or null) }`. The card shows `waits for: <reason>`, plus "(its agent blocked it)" or "block sent, the manager applies it" when either applies. **Unblock** runs `unblock ID`; it is greyed out while an unblock is pending. Every task card, and every Needs-you or Reviews card with an `id`, has **Block**. It opens a box for what the card waits for, and **Block** there runs `block ID REASON`. The script should move the card to Blocked on the next `json` (the harness board shows it at once, with `pending: "block"`).

**Details** (on every card whose `id` is a subtask ID such as `CS-17` or `ER-1/!88`, and on thread cards named by one) runs `detail ID` when pressed and shows its `md` in the reader (90% of the window wide; `Reading…` until it answers; an `ok: false` shows its `error`). The script answers `{ "ok": true, "md": markdown, "sessions": [address], "results": [{ "path", "md" }] }`: the addresses in `sessions` become session links, and a `result:<n>` link in `md` opens `results[n].md` in the reader, with **Back to details**. Nothing is cached: each press reads it again. Above the text, short links jump to its parts: **Go to:** Top, each `## Report: …`, `## Messages…`, `## History`, `## Results`; **Messages:** each message, a `**<stamp> · <who>**` line under Messages (`---` lines between messages are dropped). A link scrolls its part to the top. Each part is a separate text, so a selection stays within one part. A text without those headings shows no links. Its **Question** button opens the answer box and sends what you write to the subtask's agent, as **Ask** on its card does (`answer subtask|<ID> TEXT`; **Save draft** keeps it). In the Details tab too.

**blocked**: sessions waiting on a dialog, shown on top of In progress as **Sessions on a dialog**: `{ "address", "task", "title" (its tab), "kind" (`question`, …), "question" (what the dialog asks, markdown), "since" (ISO time asked), "harness": { "state", "next", "ask", "result" } (any notes the session keeps), "cards": [qkey] (queue cards naming it) }`; only `address` is required. The card shows the title, `kind · asked 18h ago · h.state …` chips, the question, `ask:` and `next:` notes, and `on the board: Urgent · Decide ×3` chips that filter the board to that session.

The filter box matches every word against ids, groups, text, tasks, sessions and answers. The **Task** drop-list (All, each task, No task; each with its number of cards waiting on you: in Needs you and Reviews, not counting asked ones or the other columns, so a task can show 0) shows one task's cards: queue cards and batches by their `tasks`, task cards and blocked sessions by their `task`. The pick is remembered. **Sort** beside it cycles the order within every column: the board's own (by type, then as the script lists them), **oldest first**, **newest first**. The date is a card's `since`, a task row's `updated` (a Blocked row's `block.since`), a thread's `sent`; cards without one go last. The choice is remembered on this computer.

**note** (a draft; in `draft` and on cards): `{ "nid", "qkey", "text", "at" }`, plus for the Drafts dialog's titles `id` or `name` (else `key`), `column` or `where`, `group` and `excerpt` (all optional).

**Esc** closes the innermost thing open: an answer box in the reader, the reader, the Message dialog, the Task menu, the Drafts dialog (its edit box first), the Harness view, the answer box, the filter, and only then the board.

**ACK** on an answered batch means you read it and need nothing more, and tells nobody: unlike **OK**, it runs no command. The batch moves behind an `ACKs (N)` toggle at the foot of In progress (like FYI), where **Un-ACK** brings it back. A search that matches ACKed batches shows them. The page keeps the ACKs itself (its local storage, this computer only), by batch and its number of answers, so a new answer on an ACKed batch shows it again.

**Where it lives:** the ⌘⇧H dialog, or the **Harness board** tab of the `agent-deck` layout (no × or Esc-close there: the tab strip switches back to Terminals). You choose with `open` in the config, or with Dock / Undock. A floating Herdr window (`openOverlay` kind `window`) was tried and dropped: it stopped rendering the whole board (about 100 cards, "This view could not be re-rendered… interrupted") and worked only filtered to one task.

**Dock a text:** the reader (Details, or a card's **more**) has **Dock** when the layout has the Details tab. Dock moves the text there, so you can read it at full width and switch between it, the board and your terminals. The tab has **Copy all**, **Refresh** (Details), **Undock** (back into the board's reader) and **Close** (empties the tab). Details are passed by subtask ID and re-read, and other texts are passed as they are, through the `shared` value `harness-overview.reader`. The commands `.details <ID>`, `.dock-reader`, `.undock-reader` and `.close-reader` do the same.

**Long boards:** each list (Needs you, Reviews, Waiting harness, In progress, Blocked, FYI, Closed) draws its first 15 cards, then a **Show all (N more)** button, because Herdr limits how long a render may take. A card links only the head of its text for its preview; **more** links the whole text.

**Errors** from a button show as a toast; clicking it copies the error (it sends `harness-overview.copy-error`, which copies the last error). Clicking a refresh error in the header copies it too.

**Harness view** (the `Harness` button): every subtask per task, from the board's `stats` (`[{ task, human, review, progress, blocked, closed }]`, each a list of IDs), in the columns Human (needs-decision), Review (on-review, ready-to-merge), In progress, Blocked and Done (done, closed), with totals. Hovering a count lists its IDs; pressing it shows them as chips, each opening Details. Pressing a task name filters the board to that task.

**Drafts dialog** (the `Drafts (N)` button): every draft by card, with ✎ (edit), ✕, `Send this card` per card and `Send all`.

**Message dialog** (the **Message** button beside the manager; shown when the board has a `manager`): pick the task it is for (it starts on the task the board shows) and write. The manager files it as a new subtask of that task, so a task is required: **Send** stays off until one is picked. **Send** runs `tell "for <task>: <text>"`. One message per subtask. On success the dialog closes; on an error it stays open with your text, so you can send again later.

### Reader

"more" opens the whole text in a large window. Its foot has the card's buttons, so you can act while you read: **Answer** (a queue card), **Ask** (a task or blocked session), **Ask more**, **ACK** / **Un-ACK** and **OK** (a question). The answer box opens there too; Esc closes it before the reader, and closing the reader moves an unsent answer to its card. ACK, Un-ACK and OK close the reader, since the question moves. **Copy all** at its top right puts that text (markdown) on the clipboard. To copy a part, select it and press `⌘C` (`Ctrl+C` on Linux and Windows); `⌘A` selects all of it. The text view handles those keys itself: a mod can't read the selection, so a button can't copy it. While the reader is open the cards behind it can't be selected, so a selection holds only the reader's text. Each paragraph of a text (paragraphs are separated by blank lines) gets **guess formatting** first (`format.js`): fixed rules, so the same text always comes out the same, and a paragraph that already has line breaks is left as written. In order:

1. a leading `2026-01-21 00:28` time is made bold;
2. a text opening with a bold header (`**[brief](…)** · **from `vm/t5`** (tab "…"):`) has that header, up to its first `: ` outside quotes and brackets, on its own line; so does an opening label in capitals (`DECISION (OK to post): …`, three letters or more, so `OK:` stays), made bold;
3. ` — **2026-…` (a dated update) starts a paragraph, and so does a closing ` · from …`;
4. a long quote right after `: ` (`Thread 1 …: "You're right, …"`, 60 characters or more) becomes a blockquote, with its lead-in, from the sentence it starts in, on a line of its own;
5. options at the end, `(A (Recommended) · B)`, become a bullet list;
6. inline steps or options, `1) … → 2) …` or `1) …; 2) …`, become a numbered list that ends with its last item's first sentence (what follows is a paragraph again, and may hold another list); an item's closing `;` goes;
7. a label after a sentence (`Was: …`, `Report: …`, `Options:`, `**P1 order:** …`) starts a paragraph;
8. a paragraph still over 400 characters is split at sentence ends into paragraphs of about 300 (not after `e.g.`, `i.e.`, `etc.`). Blockquotes are left whole.

Links, autolinks and code spans are never split or changed.

### The button commands

| Button | Runs | Should |
| --- | --- | --- |
| Save draft | `draft add KEY TEXT` | keep a note for that card (or task / session, below) |
| ✎ then Save (Drafts dialog) | `draft edit NID TEXT` | change its text |
| ✕ on a draft | `draft del NID` | delete it |
| Send (in the answer / ask box) | `answer KEY [TEXT]` | send that card's drafts plus TEXT now; leave other drafts alone |
| Send this card (Drafts dialog) | `answer KEY` | send that card's drafts |
| Send all (Drafts dialog) | `send` | send every draft |
| OK | `ok SENT` | accept that batch's answer (a thread without a subtask) |
| OK (subtask) | `close ID REASON` | close that subtask, saying why |
| Send (Message dialog) | `tell TEXT` | send TEXT to the manager now; fail (`"ok": false`) when it can't, such as while the manager waits on a dialog a message would answer |

**KEY** is a card's `qkey`, an answer entry's `key`, `task|<task>` (the **Ask** button on a task card; a task's own `key` if it has one) or `session|<address>` (**Ask** on a blocked session). For the last two the script should send your text with what it knows about that task or session, so the reader has the context.

Commands for keys: `harness-overview.drafts` toggles the Drafts dialog, `harness-overview.message` opens the Message dialog, `harness-overview.refresh` rereads, `harness-overview.task <name>` / `harness-overview.task` pick a task / all.

Each prints `{ "ok": true, … }` or `{ "ok": false, "error": "…" }`. After **Send** the page says "not pinged" when the reply has `"pinged": false`.

## Files

- `main.js`: the page. `board.js`: config, columns, links, titles, tasks, drafts and threads, tested in `board.test.mjs` (`node --test board.test.mjs`). `format.js`: the reader's guess formatting, tested in `format.test.mjs`.
- `example/board.py`: the example script (stdlib Python), tested in `example/test_board.py` (`python3 -m unittest test_board.py` from `example/`).
- `kanban.svg`: Lucide `square-kanban` (ISC).

What it runs: only your command (`exec sh -c`), and `open` / `xdg-open` for a link you click. It writes nothing itself except its own local storage (the last board, the task pick, ACKs).
