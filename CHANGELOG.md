# Changelog

What changed in `agent-deck`, newest first. Dates are when it landed on `main`.

## 2026-12-24

### Added
- **Harness board, sort by date:** a **Sort** button beside the Task drop-list cycles the order of cards in every column: the board's own order (as before), oldest first, newest first. The date is the card's newest message; a Blocked card goes by when it was blocked; cards without a date go last. The choice is remembered. Tests: `columns` with an order, `nextSort`, `cardDate` in `board.test.mjs`.

## 2026-12-22

### Added
- **Harness board, short links in Details:** a long Details text (CS-16's runs to ~500 lines) has a bar of short links under its title, in the reader and in the docked Details tab. **Go to:** Top, each report, Messages, History and Results. **Messages:** one link per message, by time and sender (`12-22 09:45 · answer`). A link scrolls its part to the top. Each part is its own text now, so a selection stays within one part; **Copy all** still copies everything. Other texts opened with **more** are unchanged. Test: `readerParts` in `board.test.mjs`.

### Changed
- **Harness board, wider reader:** the reader dialog (Details and **more**) takes 90% of the window's width instead of a fixed 900 px; its height is unchanged.

### Fixed
- **Harness board, scrolling under a dialog:** a wheel or trackpad scroll over the reader, Message, Drafts or Stats dialog also scrolled the board's column underneath. Each dialog's backdrop now stops wheel events, so only the dialog scrolls.

## 2026-12-08

### Changed
- **Harness board, Message needs a task:** harness `04e3437` rejects a Message with no task, because a task-less one used to land in an inbox file nobody reads. The Message dialog has no **No task** choice now, and **Send** stays off until a task is picked. The manager files each message as a new subtask of that task. Test: `messageText` in `board.test.mjs`.

## 2026-12-07

### Fixed
- **Harness board, links asked on every click:** the Open / Copy / Show menu came up on a plain click too, because Herdr's text view reports a link click without its modifier keys. Now it shows only on ⌘-click (Ctrl-click off macOS), as in a terminal; the window's mouse release, which carries the keys, is checked. The same goes for link chips and URL titles. Session and result links still act on any click. Test: `linkPress` in `board.test.mjs`.

### Added
- **Harness board, links ask what to do:** a web link in card text, the reader or the docked Details tab opens Herdr's link-actions menu (Open / Copy / Show), the menu a ⌘-clicked terminal link shows. Before, it opened in the browser at once. Herdr's text view doesn't say whether ⌘ was held, so a plain click opens the menu. Session and result links still act at once. Test: `linkMenu` in `board.test.mjs`.
- **Harness board, Question in Details:** Details (in the reader or the Details tab) has a **Question** button: write to the subtask's agent there, sent through the manager like **Ask** on a card. It works for any subtask, including ones with no task row on the board (`hboard.py` now keeps every subtask in its snapshot). Tests: `detailActs` in `board.test.mjs`; `test_question_from_details_reaches_a_subtask_with_no_board_row` in harness `board/test_hboard.py`.
- **Harness board, dock a text to read it carefully:** the reader (Details, or a card's **more**) has **Dock** and **Close** buttons; Close replaces its ✕. **Dock** moves the text into a third tab, **Details** (**Terminals | Harness board | Details**), where it fills the main area. You can switch between it, the board and your terminals, and it keeps its place. Docked Details are re-read by subtask ID, and the tab has a **Refresh** button. In the tab, **Undock** puts the text back into the board's reader, and **Close** empties the tab. Both return to the board. The text moves through Herdr's `shared` value `harness-overview.reader`. The commands `harness-overview.details <ID>`, `.dock-reader`, `.undock-reader` and `.close-reader` do the same, so keys can be bound to them. Tests: `dockedText`, `hasNode`, `takeUndock`, `boardMode` in `board.test.mjs`.

### Fixed
- **Harness board, docked tab "could not be rendered… interrupted":** after **Dock**, Herdr stopped the tab's first render, partway through linking card texts. Cards keep their whole story now: 136 texts, 250k characters, the longest 28k. A docked block also gets less render time than the ⌘⇧H dialog. Now a card links and repairs only the head of its text, enough for its 140-character preview; the whole text is linked when **more** opens it. Each list draws its first 15 cards, followed by **Show all (N more)**. Search and the task filter still cover every card. Tests: `preview`, `capped` in `board.test.mjs`.

### Added
- **Harness board, dialog or docked, your choice:** a new `open` setting in `config.json`, `"dialog"` (default) or `"docked"`, decides where ⌘⇧H shows the board. In docked mode it selects the Harness board tab and closes the dialog. **Dock** in the dialog and **Undock** in the tab save the setting and move there. The commands `harness-overview.dock` and `.undock` do the same, for keys. `docked_layout` and `layout` can name other layouts (both default to `agent-deck`). Tests: `parseConfig`, `withOpen`, `openPlan` in `board.test.mjs`.
- **Harness board as a docked tab:** the `agent-deck` layout now has **Terminals | Harness board** tabs over the main area. The board stays open next to your work, and the tab strip switches between the two. In the tab the board has no close button. A floating window was tried first and dropped: Herdr stopped rendering the full board in a window. Test: `boardMode` in `board.test.mjs`.

### Fixed
- **Harness board, questions answered by a state change:** INF-7, 9, 11, 12, 14, RR-TOK, HAR-8/9 and ER-15/18 sat under Waiting harness for days. The manager had answered by moving each subtask to on-review or needs-decision with a note, and wrote no answer file. Such a move, after your newest question and with no newer outbox message, now counts as the answer, and the note shows on the card. INF-6 and INF-10, which you closed with OK after asking, now go to Closed. Tests: `InboxThreads` in `test_hboard.py`.

### Changed
- **Harness board, the backend gets the ping:** the harness now has an event-driven backend (HAR-9, harness README §3e), and the manager t11 no longer claims inbox files. After every write to `inbox/` (Send, Message, OK, Block, Unblock), `hboard.py` runs `ssh <host> harness-ping "board: <file>"`, which starts the dispatcher at once. Only if that fails, because the units were rolled back, does it ping t11 as before. Before this, every action also told t11 to claim the file, so t11 and the backend raced for it. The OK text on an answer already matched what `hio` now expects. Tests: `BackendPing` in `test_hboard.py`.

## 2026-12-04

### Fixed
- **Harness board, a subtask you closed leaves Reviews:** ARCH-1 and ARCH-2 were closed with OK (`Closed: merged`), but their merge cards stayed under Reviews. A card took its column from its outbox message, whatever the subtask's state. Now a subtask with a `Closed:` reason moves to the Closed list, unless a question of yours is waiting on it. Subtasks the manager set done before the only-you-close rule have no reason (CS-24, RR-5 and six more); they keep their cards until you OK them. Test: `InboxThreads` in `test_hboard.py`.
- **Harness board, OK on a subtask:** **Close <ID>** showed the script's help text as an error, and nothing was closed. `hboard.py`'s list of known commands didn't include `close`. A test in `test_hboard.py` now runs every command the help lists through the CLI.

### Added
- **Harness board, copy an error:** a toast's text can't be selected, so the error toast of a failed action now reads *Harness: click to copy the error*. Clicking it sends `harness-overview.copy-error` to the board, which copies the full error to the clipboard. The toast stays up for 15 s. A refresh error in the header copies when clicked as well. The board has to be open for the copy to work. Test: `errorToast` in `board.test.mjs`.
- **Harness board, Harness view:** a **Harness** button in the header opens a table of every subtask by task, in five columns: **Human** (needs your decision), **Review** (on review or ready to merge), **In progress**, **Blocked** and **Done** (done or closed), with totals underneath. Tasks with the most open work are listed first. Hovering a count lists its IDs, and pressing the count shows them as chips; each chip opens Details. Pressing a task name filters the board to that task. `hboard.py` sends the counts as `stats`, covering all subtasks, including ones the board shows only as a card. Tests: `statsTable` / `escapeStep` in `board.test.mjs`, `InboxThreads` in `test_hboard.py`.

## 2026-12-02

### Added
- **Harness board, only you close a subtask:** **OK** on a subtask (any card or In-progress card, and in the reader) asks *why it is done*, then **Close <ID>** runs `close ID REASON`. That writes `inbox/<task>@<ID>@done.txt`. Under the new harness rule (README §2a), only that file closes a subtask: `bin/hio claim` sets it done with your reason, and the manager can no longer set done or closed itself (`hio state` turns it into on-review). A message about a finished subtask reopens it and shows under Waiting harness. Before, CS-29 was closed when its agent finished, and the request you sent afterwards vanished. Tests: `closeArgs` / `escapeStep` in `board.test.mjs`, `CloseByUser` in `test_hboard.py`, `OnlyTheUserCloses` in `test_hio.py`.
- **Harness board, Details for a decision that points elsewhere:** MDET-2's decision said "options: MDET-3..9 (see h.result)", but the options were only in a label on the agent's session. Now `bin/hio out` adds the agent's `h.result` for that subtask to the message when the message is written. In Details, a result file the subtask's own messages name belongs to it, whatever its name (MDET-2's plan is `MDET-1-plan.md`). When the subtask has no report of its own, the first such file is shown in full. Two reports with the same name are labelled with their task (`infra/INF-7-runner-807.md`). Tests: `test_hio.py` `OutKeepsTheResult`, `test_hboard.py` `SubtaskDetail`.
- **Harness board, closed subtasks:** done and closed subtasks used to drop off the board. Now they are listed behind a **Closed (N)** toggle under FYI, newest first, one line each; pressing a row opens its Details. A search unrolls the list (`INF-4` finds it). `hboard.py` sends them as `tasks` rows with `column: "Closed"`, except one that already has an FYI card. Tests: `columns` in `board.test.mjs`, `InboxThreads` in `test_hboard.py`.

## 2026-12-01

### Changed
- **Harness board, Details shows the report:** a result file named after the subtask (`INF-7-runner-807.md`) now appears in full under **Report**, above the messages, rather than only as a link. Details also lists the subtask's other result files: those whose text names its ID and those its report names. INF-7's host data (`devops-inf7-runner807*.md`) had been missing. A file named after another subtask (`CS-10-plan.md` mentions CS-17) stays with that subtask. The change is all in `hboard.py`, with tests in `test_hboard.py`.

## 2026-11-30

### Changed
- **Harness board, no Questions column:** a question or answer you send about something stays on its card, which shows the conversation (newest first; Details has all of it) and moves under **In progress**, **Waiting harness**, until the manager replies. The script (`hboard.py`) now folds a waiting thread into its card instead of sending it as a batch. The only threads left, messages for a new subtask without an ID yet, show there too; ACKs sit at the foot of In progress.
- **Harness board, OK asks once more:** OK accepts an answer and closes its thread, so the first press turns it into **Accept answer?** with **Cancel**, and only the second press sends it. An OK had gone out on INF-4 when Send was meant. Esc cancels it. Test: `okPress` in `board.test.mjs`.
- **Harness board, search ignores case** inside `matches` as well, not only because the page lowercases what you type. Test in `board.test.mjs`.

### Fixed
- **Harness board, Send with nothing to send** says "Nothing to send" instead of doing nothing. Test: `sendArgs` in `board.test.mjs`.
- **Harness board, Esc** closes an open Block box first; it used to close the whole board. Test: `escapeStep` in `board.test.mjs`.

### Added
- **Harness board, search unrolls FYI and ACKs:** while the search box matches cards behind the FYI or ACKs toggle, they show, and the toggle reads "FYI (N): matches your search" (it can't hide them until you clear the search). Test: `folded` in `board.test.mjs`.
- **Harness board, Details:** a **Details** button on every subtask card (In progress, Blocked, Needs you, Reviews, FYI) and on Questions entries named by a subtask opens everything about it in the reader: its fields (its agent as a session link), every message newest first, its history and its result files. It shows nothing from the agent's live session, which may be on another subtask by now. It runs the script's new `detail ID` when pressed; a result file opens in the reader, with **Back to details**. Tests: `subtaskId`, `resultIndex`, `detailMarkdown` in `board.test.mjs`.
- **Harness board, Blocked column:** park a subtask that waits for something. **Block** on a task card, or on a Needs-you or Reviews card, asks what it waits for and runs `block ID REASON`. The card goes to a new **Blocked** column (between In progress and Questions), which shows what it waits for and since when. **Unblock** there runs `unblock ID`. The strip of sessions stuck on a dialog is now called **Sessions on a dialog**, so the two aren't confused. Tests: `columns` (`parked`), `blockArgs`, `blockLine` in `board.test.mjs`.

## 2026-11-23

### Changed
- **hc with `hc report`:** the README links to the [zztalker/herdr-core releases](https://github.com/zztalker/herdr-core/releases) page (the newest `*-report.1` build there) instead of one tag, so it no longer needs an edit for each build. No mod code changed.
- **Harness board, task list numbers:** the numbers in the Task drop-list (All, each task, No task) count only the cards in Needs you and Reviews: what waits on you. Tasks with none still show, with 0. Test: `taskOptions` in `board.test.mjs`.

### Added
- **Harness board, ACK an answer:** an answered question batch has **ACK** beside **OK**: read, nothing to send. It hides behind an `ACKs (N)` toggle in Questions, like FYI, with **Un-ACK** to bring it back; nothing is sent and the script isn't called. A new answer on the batch brings it back. Tests: `ackKey`, `splitAcks`, `keepAcks` in `board.test.mjs`.
- **Hidden tags:** labels starting with `h.` (the harness's notes on a session, such as `h.state` and `h.next`) no longer show as chips on the Overview's cards. The label editor (the tag icon) still has them, folded under **Hidden tags (N)**: click to show and edit them. Tests: `customLabels` in `agent-deck-overview/labels.test.mjs`, `hiddenKey` in `agent-deck-labels/edit.test.mjs`.
- **Harness board, Message to the manager:** a **Message** button beside the manager in the header opens a dialog: pick the task (it starts on the one the board shows) and write; **Send** runs the script's new `tell TEXT` command with "for <task>: <text>". A failed send (the manager waits on a dialog) keeps the dialog and your text. The example script has `tell` too. Tests: `messageText`, `messageTask`, `escapeStep`, `dueRefresh` in `board.test.mjs`; `tell` in `example/test_board.py`.

### Fixed
- **Harness board, reader keeps your place:** the timed refresh no longer sends a long text in the reader back to its top. It waits while the reader is open, as it already did while you typed an answer, and runs once you close it. Test: `dueRefresh` in `board.test.mjs`.
- **Harness board, copy a part of the reader:** the reader says how: select the part and press `⌘C` (`Ctrl+C`); the button is now **Copy all**. A selection in the reader no longer picks up text from the cards behind it: they can't be selected while it is open.
- **Harness board, Esc:** Esc closes the reader (then the Task menu, the Drafts dialog, the answer box, the filter) before the board. Herdr's Esc in a dialog overlay is `overlay.close`, a key binding that ran before the page's own key handler and closed the whole board; the page now takes that action itself and keeps the keyboard focus after a click on it. Test: `escapeStep` in `board.test.mjs`.
- **Harness board, cards you asked or answered about leave Needs you and Reviews:** an Urgent, Decide, Ready to merge or On review card with a question status (sent, answered, OK sent, accepted) waits on the harness, not on you, so it shows under In progress, "Asked or answered by you, waiting on the harness", until the manager takes it off its list. Test: `columns` in `board.test.mjs`.

## 2026-11-21

### Changed
- **Harness board, Copy in the reader:** a `Copy` button at the top right of the reader puts the text it shows (markdown, with its links) on the clipboard.
- **Harness board, titles and cut text:** a card without an id is titled by its first bold or link text (`ER-3 report`), not its column; a question about a URL is titled by the text its quote links it with; a link cut off by the script's excerpt shows its text and `…` instead of raw markdown. The page no longer stops with "This view could not be rendered: interrupted": threads are built only on click and card texts are cached. Tests: `cardTitle`, `entryTitle`, `repairCut`, `memo` in `board.test.mjs`.
- **Harness board, readable reader:** dense one-line texts get deterministic "guess formatting" in the reader (`format.js`): a header line, a paragraph per dated update, numbered steps and option lists, label paragraphs, long text split at sentence ends; links and code are never touched and text with line breaks is left as written. On the real board 56 of 212 texts change, none loses a character of content. A question's **Thread** link (and `more` on it) shows the whole thread: what it was asked about, then every batch's questions and answers, oldest first. Tests: `format.test.mjs`, `threadOf` / `threadMarkdown` in `board.test.mjs`.
- **Harness board, smaller cards and a reader:** card texts (and questions, answers, notes) are cut at about 140 characters; `more` opens the whole text, formatted with working links, in a large reader window (`Esc` closes it) instead of growing the card.
- **Harness board, blocked sessions say why:** each one shows its tab title, what its dialog asks, how long ago, its harness notes (`h.state`, `ask`, `next`) and which board cards name it (click to filter to them). New optional `blocked` fields: `title`, `kind`, `question`, `since`, `harness`, `cards`; the example script fills them. The filter box matches them too.
- **Harness board, Ask:** task cards, blocked sessions and questions still waiting for an answer have an **Ask** button: the same box as Answer (Send now, or Save draft). It passes `task|<task>` or `session|<address>` as KEY (a question entry its own key), so the script can send your text with that task's or session's context; the example script handles both. Tests: `taskKey`, `sessionKey`, `notesFor` in `board.test.mjs`; `example/test_board.py`.
- **Harness board, Questions:** each question shows the item it was asked about (the quoted line, with its links and sessions clickable) and an `asked from <column>` chip. A title that is a URL reads as people name it (`app!183`, `tool#12`, `app job 4506831`, `ABC-123`) and opens on click, here and in the Drafts dialog; bare URLs in card text get the same short names. Tests: `shortTitle`, `knownSessions` in `board.test.mjs`.

## 2026-11-20

### Added
- **Harness board** (new `harness-overview` mod, `⌘⇧H`, and a board icon beside the Overview icon in the Agents footer): four columns (Needs you, Reviews, In progress with blocked sessions, Questions) filled by a script you name in `~/.config/herdr-app/data/harness-overview/config.json`, outside `layouts/` and `mods/` so it never travels with them. Card text is markdown with clickable links (links, bare URLs, and session addresses that go to the session). A `Task` drop-list shows one task's cards. Answer a card from the board: **Send** sends it now, **Save draft** keeps it; **OK** accepts an answer, **Ask more** follows one up. `Drafts (N)` lists every draft by card, to edit, delete, or send one card's or all. Keys can name `harness-overview.drafts`, `.refresh` and `.task <name>`. Without the config the page says so, shows the format and runs nothing. The format, the commands and an example script with working buttons are in [`mods/harness-overview/README.md`](agent-deck/mods/harness-overview/README.md). Tests: `harness-overview/board.test.mjs`, `harness-overview/example/test_board.py`.

## 2026-11-12

### Changed
- **Cursor agents:** the README and recipe point to the Cursor hook now shipped in [herdr-agent-waiting-mod](https://github.com/zztalker/herdr-agent-waiting-mod) ([`1a34c00`](https://github.com/zztalker/herdr-agent-waiting-mod/commit/1a34c00)). With it a Cursor Agent CLI pane is an agent card (status, Cursor's icon), not a program. Its one installer, `agent-waiting/hooks/install.sh`, installs the Claude Code (Waiting) and Cursor hooks for whichever agents a machine has, and warns when hc has no `hc report`; the hc build to use is now [0.1.21-report.1](https://github.com/zztalker/herdr-core/releases/tag/0.1.21-report.1). No mod code changed.

## 2026-11-09

### Added
- **Label badges on the rail:** a session with a `task` or `role` label shows their first letters (`CR` for cloud-scan / reviewer) instead of its program icon. Without labels the icon stays.
- **One color per task:** a badge's color is its task's, one of 10 that can't be confused, with a palette for the dark and the light appearance. It's worked out from the task's name, and a task whose color another task on the rail already has takes the next free one, so up to 10 tasks on screen never share. A task keeps its color while it stays on the rail. (The first version colored by the first letter, from 26 colors; too many of them looked alike at badge size.) Tests: `agent-deck-agents/badge.test.mjs`.
- **Choose a task's color:** a Color row in the label editor (`Auto` and the 10 colors) saves a color for the task, shared by all its sessions and kept across restarts (`agent-deck.task-colors` in Herdr's shared state).
- **The rail looks like herdr-app [PR #286](https://github.com/herdrdev/herdr-app/pull/286)** (by ali, ported into `agent-deck-spaces` and `agent-deck-agents`, which don't get Herdr's changes): spaces are centered colored avatars with a status dot when they need you, agents are their program's icon and status mark, and the `«` / `»` button is a 26px button. The hover cards stay. The PR's `workspace-chrome` part (the brand row, snapping out of in-between widths) arrives with Herdr, since agent-deck uses that mod as shipped.
- **Copy link on Agents cards:** resting on a Claude Code card in the Agents column (or its hover card on the rail) shows the link icon, as on Overview cards.
- **`«` / `»` in the Agents footer:** `«` narrows the sidebar to the rail, `»` brings back its width.
- **The focused agent stands out on the rail:** `selected` background and an `accent` border, as its wide card has.
- **Labels in pane headers** (new `agent-deck-pane` mod, a clone of the shipped `pane`): a terminal's own labels show at the right end of its pane's top line, styled like the Overview's chips (name dimmed, value bright, tooltip `key=value`). Tests: `agent-deck-pane/labels.test.mjs`.

### Fixed
- **Tab names follow the session:** a tab named only after its program (`Claude Code`) shows the agent's chat title. Tabs History reopens are no longer named after the title they had then, so a later `/rename` shows there too. Clearing a stale name (an empty `tab.rename`) hands it back.
- **Copy link and "bring to front" for sessions on this computer:** Herdr reports the shell wrapper's pid (`fish -lic 'command claude; exec fish'`), not claude's, so Copy link found no session and History or a `herdr-resume://` link opened a second copy of a running one. `SESSION_OF` now looks at the wrapper's child, `SESSIONS` lists a running session under its parent's pid too. Run `resume-link/install.sh` again to update the link handler.
- **Path titles:** an agent whose title is a path (`~/src`) no longer shows as `src` in the Agents list (`agent-deck-agents/title.js`).

## 2026-11-06

History search and resume links follow the design of Martin Krcho's Herdr setup ([GitHub](https://github.com/martinkrcho) · [LinkedIn](https://www.linkedin.com/in/martinkrcho/)): an index of Claude Code transcripts kept on each machine, `claude --resume` to reopen, and the `herdr-resume://<machine>/<session-id>` link format, so links work with either handler. Thank you, Martin. The code here is agent-deck's own implementation.

### Added
- **History** (new `agent-deck-history` mod): a dialog that searches past Claude Code sessions on every connected machine, opened from a search icon beside the Overview icon in the Agents footer (or `mod.open:agent-deck-history`).
  - An empty box shows Recent (the last 8, without the ones running now); typing matches every word in the title (a `/rename` wins over Claude's own), folder or machine (`local` for this computer), newest first, up to 50, running ones marked `running`.
  - A pasted `herdr-resume://` link or a bare session id finds that one session.
  - ↑ / ↓ and Enter, or a click: a running session comes to the front; any other reopens with `claude --resume <id>` in a new tab on its machine (in a space in the same folder first), in the nearest folder that still exists.
  - Each machine keeps `~/.cache/agent-deck-history/index.tsv`: only new or changed transcripts are read again (the first scan of a busy machine took 3–14 s here, later ones ~0.15 s), and a scan cut short keeps what it read. Headless Agent SDK runs are left out.
- **Full text** in History: a check button beside the search box (remembered, or `agent-deck-history.full`) searches inside the conversations too. Each machine greps its titled sessions' transcripts for the typed text, literally and in any case (`grep -F -i`, at least 3 characters, after a 0.4 s pause), and each card gets a third line: the first matching conversation line, shortened to the words around the match, with the match picked out. Only user and assistant lines count (tool output included): the instructions injected into every session and the raw API-request copies are skipped, so a word from your CLAUDE.md doesn't match every session. Here: about 0.2 s per VM, 5 s on a Mac with a 987 MB transcript.
- `agent-deck-history.search <text>` types a search into the open History dialog.
- **The Overview remembers the task filter:** the last pick in the `Task ▾` menu applies the next time the Overview opens. `agent-deck-overview.task <name>` picks a task (`task` alone: all).
- **Resume links:** `Copy link` on History rows and a link icon on Claude Code cards in the Overview copy a `herdr-resume://<machine|local>/<session-id>` link. A running card's id is read on click from `~/.claude/sessions/<pid>.json` on its machine (no link before the first message).
- **`resume-link/`** (macOS): `install.sh` builds `~/Applications/Agent Deck Resume Link.app`, which opens `herdr-resume://` links: it brings the session to the front if it runs, else reopens it as History does. Log: `~/Library/Logs/agent-deck-resume.log`. Python 3, standard library only; tests in `test_agent_deck_resume.py`.
- Tests: `agent-deck-history/history.test.mjs` (runs the scan script on a fake home: titles, the index, a scan killed halfway, live sessions) and `agent-deck-overview/resume.test.mjs`.
- **Labels on cards.** A terminal's own labels (`hc label t7 role=reviewer`) show as `key value` chips on Overview cards, on both tabs. Herdr's own labels (`where`, `herdr.*`) are left out.
- **Label editor** (new `agent-deck-labels` mod): a dialog with Role and Task fields, `+ Add label` for other `key=value` rows, and Save / Cancel (Enter / Esc). Save runs `hc label` with only what changed; an emptied value removes the label. Keys with spaces or `=`, or starting with `-`, are refused.
  - Suggestions under the field being typed: values from every live terminal on every machine, plus, for tasks and roles, the ones saved before (kept in the mod's localStorage, most recent first, 50 at most).
  - Opened from a tag icon on every agent card in the Overview, from a tag button beside `+` in the tab bar (labels the focused terminal, agent or shell; its tooltip lists the current labels), or with `mod.open:agent-deck-labels`.
- **Task filter** on the Overview: a `Task ▾` menu beside the filter box lists every task with its count, plus `No task`; picking one filters both tabs (tabs read `Agents 1/21`).
- Commands `agent-deck-overview.label` (label the focused agent) and `agent-deck-overview.tasks` (open or close the task menu).
- New `agent-deck-tabs` mod: Herdr's shipped `tabs` (0.1.13) with the tag button; the layout uses it instead of `tabs`.
- Tests: `agent-deck-overview/labels.test.mjs` (chips, task filter) and `agent-deck-labels/edit.test.mjs` (suggestions, cache, `hc label` arguments).
- **Usage on the Overview's Terminals tab.** A `Usage` button in the title row measures every machine at once and shows `CPU · MEM · Disk` in percent under each machine's lane header: amber from 75%, red from 90%. A machine that is not connected, or does not answer, shows why instead. It measures only when pressed, about a second per machine, all in parallel.
- `agent-deck-overview.usage` command: switches to the Terminals tab and measures (keys can name it).
- `mods/agent-deck-overview/usage.js` (the measuring script and its parser) with tests in `usage.test.mjs` (`node --test usage.test.mjs`).

### Changed
- The Overview now also runs `hc exec [--on <machine>] -- sh -c <script>` when Usage is pressed. The script only reads (`/proc/stat`, `/proc/meminfo`, `df` on Linux; `top`, `vm_stat`, `sysctl`, `df` on macOS).
- The layout now writes labels when you save them in the editor (`hc label`); everything else stays read-only.
- History runs a read-only scan script on each machine with `hc exec` while its dialog is open; it writes only its own cache, `~/.cache/agent-deck-history/index.tsv`.
- The Agents footer holds two icons (Overview, History); on the narrow rail it is 76px tall instead of 52px.

## 2026-11-05

### Added
- **Waiting** state: an idle agent whose own hook still reports background work (`hc report state=working:id=bg`) shows as Waiting in the sidebar and in the Overview's Working lane. Needs the Claude Code hook from [herdr-agent-waiting-mod](https://github.com/zztalker/herdr-agent-waiting-mod) and an hc with `hc report`.

## 2026-11-04

### Added
- `+` on each Overview Terminals lane opens a new space on that machine.

## 2026-11-02

### Added
- Filter box on the Overview: every typed word must appear on a card, or it is hidden.
- Grabbable divider between Spaces and Agents; the Agents header rolls Spaces up.

### Docs
- README leads with the agents Overview; `preview.png` is the Overview (herdr.dev card picture).
- Divider cursor note says what was seen, with the right Herdr version.

## 2026-11-01

### Added
- First version of the `agent-deck` layout: `agent-deck-spaces`, `agent-deck-agents` and the `agent-deck-overview` board.
- Settings preview picture for the layout.
- Tabs holding one agent take the chat's name, so Herdr's alerts say which chat.
