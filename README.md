# Notewii Local

**A quieter place for notes, with a review trail for local coding agents.** Notewii Local stores notes and their connected evidence, decisions, tasks and checks in a single Relate graph on your device. An agent gets the context connected to a page and proposes a change. Notewii checks every proposal, applies it automatically or after your approval (your choice), and records it in the graph.

## Use case

For people who keep notes and work with coding agents. An agent needs the right context, not the whole notebook, and you need to see what a change rests on. The relationships that matter are page to page, page to sub-page, database to row, and note to decision, evidence, check and review.

## Why Relate

A note is only trustworthy when you can see what it rests on: the decision it follows, the evidence behind that decision, the check that validated it. These are **relationships**, and the questions a reviewer or an agent asks are **path questions**:

| Question in the app | Why it is a graph question | Relate query shape |
| --- | --- | --- |
| *Why this context?* What is this note connected to? | Mixed node types at different distances, with the path to each | `(note)-[*1..3]-(context)` with a hub-free path predicate |
| *If you approve, check these related notes* | Notes that depend on the same decision or evidence | Variable-length path whose middle nodes must be knowledge (`ALL(n IN nodes(p)[1..-1] WHERE …)`) |
| *What is confidential?* | Everything nested under a marked page, up to 20 levels deep | `(page)-[:CHILD_OF*1..20]->(marked)` and `(:Database)-[:HAS_ROW]->(page)` |
| May the agent cite this? | Is the cited node reachable from the note? | The same neighbourhood query, used as a check |

In a document store these become application-side joins. In SQL they become recursive CTEs over a polymorphic edge table. In Relate each one is a Cypher pattern.

### How it uses Relate

- **Mode:** single file, embedded in the Node.js API through `@relate/relate`.
- **What the graph models:** notes, databases, tasks, decisions, evidence, checks, proposals and review decisions, and the relationships between them.
- **Where the data lives:** the persistent sample store is [`data/notewii.rl`](data/notewii.rl) in this repository. Your own workspace is a separate per-user file (paths under [Try it locally](#try-it-locally)).

**Why this mode:** the graph engine runs in-process from one `.rl` file. There is no database server to install, no port to open and no account. The whole notebook, including its review history, is one local file you can back up or delete. That fits a privacy-first notebook, and it lets the app ship as one npm package (`npx notewii`). The local API is the only process that opens the writable database; the MCP bridge calls that API instead of opening the file a second time.

### How the graph is used

| Feature | Graph work in Relate |
| --- | --- |
| **Connected pages** under every page | A variable-length Cypher path (`-[*1..3]-`) returns the page's neighbourhood. Pages in it are listed under the page with what they connect through (for example, the decision both follow). |
| **Search** (⌘K) | Pages containing the words show as you type. Relate then adds pages connected to those matches through links, relations, decisions or evidence, even when they do not contain the words. |
| Bounded agent context | Traversals never pass through the `Workspace` or `Agent` hub nodes (`NONE(n IN nodes(path) WHERE n:Workspace OR n:Agent)`), so an agent gets a note's connected context, not every note in the workspace. |
| `[[Note title]]` links | Saving a note replaces its `LINKS_TO` relationships in the same transaction. Links and backlinks extend the context immediately. |
| Verified citations | An agent's proposal can cite up to eight decisions, evidence, checks or notes. Relate rejects any citation that is not connected to the target note. |
| Review lineage | Approval records a `ReviewDecision`, applies the change only if the note has not changed since the proposal (revision hash), and links the note `SUPPORTED_BY` the cited evidence. |
| Page tree | Drag pages and databases in the sidebar to reorder them or nest them under a page. Nesting is a `CHILD_OF` edge, so a page's parent and sub-pages are part of its connected context. |
| **Private information** stays on the device | Mark a page confidential and Relate finds everything under it (`CHILD_OF*`, `HAS_ROW`) in one query; none of it, not even its title in a `[[link]]` elsewhere, is sent to the agent, and context paths that pass through it are dropped. Your own sensitive words and detected emails, phone numbers, card numbers, ID numbers and API keys become placeholders such as `⟦EMAIL_1a2b3c4d⟧` before anything leaves, and are matched back when the agent's change returns. |
| Workspaces | A top-level page can point to a folder on your device. Its board is a `Database` under the page (`CHILD_OF`), and each card is a note, so a card's tasks, results and proposals stay connected to it. |
| Page databases | A database is a `Database` node with `HAS_ROW` edges to its rows. Each row is an ordinary note, so agents and context see it. A relation column is stored as `RELATES_TO` edges, so Relate traverses it like any other link. |

## Try it locally

Requirements: Node.js 20.19+ or 22.12+ on macOS (arm64/x64), Linux (x64/arm64) or Windows x64. Relate ships native libraries for these platforms.

**One command** (serves the app and API on one loopback port):

```sh
npx notewii
```

Your browser opens <http://127.0.0.1:4174> (add `--no-open` to skip that). Run `npx notewii@latest` to make sure npx is not reusing an older cached version. Your workspace starts empty and is saved in the per-user file described below. Add `--demo` (`npx notewii --demo`) to open a disposable copy of the sample graph instead. Set `NOTEWII_PORT` to use another port. Press Ctrl+C to stop; the graph is checkpointed on exit.

**From a clone** (development mode with hot reload; the included `.tool-versions` selects Node 26.13.1 with mise):

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The API listens on `127.0.0.1:4174`. A new development workspace starts empty and saves to a private, per-user Relate file. Existing workspaces are kept. On macOS the database is `~/Library/Application Support/Notewii Local/notewii.rl`; Linux uses `$XDG_DATA_HOME/notewii-local/notewii.rl` (or `~/.local/share/notewii-local/notewii.rl`); Windows uses `%LOCALAPPDATA%\Notewii Local\notewii.rl`. Set `NOTEWII_DB_PATH` to use a different persistent file.

```sh
make test
```

To try the seeded walkthrough without changing your local workspace, run:

```sh
npm run dev -- --demo
```

Demo mode opens a fresh copy of the fictional graph from `data/notewii.rl` in a temporary directory. Notes, tasks, proposals and approvals in that run are removed when you stop the dev server with Ctrl+C. `--demo` refuses to start when `NOTEWII_DB_PATH` is set, so it cannot accidentally use a persistent file.

## Let Notewii start your agent

**Provider, model and keys:** the notebook, graph, search and sample proposal work without a model or a key. The agent chat uses the Codex CLI (OpenAI) or Claude Code (Anthropic) installed on your machine. Sign in or set your API key in that CLI, not in Notewii, which has no key field. Pick a model in the agent panel or in Settings. With **Default model**, Claude Code uses its configured default, and Codex uses its built-in default because its user configuration is ignored.

On first launch, Notewii asks whether it may start a local coding agent. Choose **Codex** or **Claude Code** (whichever is installed on your `PATH`), or **Not now**. You can change this later in **Settings** (bottom left). Type a message about the open note in the agent panel and send it: the message becomes a task for that note and Notewii starts the agent on this device for that task. A question gets an answer in the panel. A request to change the note becomes an edit that is applied automatically and recorded; turn off **Apply the agent's changes automatically** in Settings to review each one in **Needs your approval** first. Messages sent while the agent works wait under **Queue** and run next.

Each run is limited:

- Notewii uses a fixed command line and no shell. The only choices from the app that reach it are a model from the list and a workspace folder you set.
- Outside a workspace, the agent runs in an empty temporary folder that is removed afterwards. It may run for up to 10 minutes, one run at a time, and you can stop it.
- The only MCP server it gets is Notewii's. Outside a workspace, Claude Code runs with no built-in tools (`--tools ""`, `--strict-mcp-config`, `--permission-mode dontAsk`). Codex runs `exec` in the read-only sandbox with `--ignore-user-config`, and plugins, apps, browser use, computer use, sub-agents, image generation and web search turned off. Its own sign-in is still used.
- The agent can change pages only by proposing through the Notewii tools. Only the app applies a proposal: automatically when you leave auto-apply on (the default), or when you approve it. The agent cannot change that setting, and every applied change keeps its review record.
- The agent uses your own sign-in and model provider. A run may count against your plan or bill your account. Starting agents from Notewii is not available on Windows yet; connect through MCP instead.

## Workspaces: let the agent work on a folder

A workspace is a top-level page tied to a folder on your device. Create one from **Home** or the sidebar, or use **Set a folder** on a top-level page. Pick the folder in the system dialog (macOS, or Linux with `zenity`) or type its full path. The page moves to **Workspaces** in the sidebar and gets a Kanban board: **Todo**, **In progress**, **Needs approval** and **Done**. Pages can sit under it like any other page.

- **Todo runs by itself.** When an agent is chosen, it takes the cards in Todo one at a time, moves each to In progress and then to Done. A card it could not finish goes to Needs approval with its reason and is not retried until you move it back to Todo. Each card is an agent run on your plan. Up to 20 queued tasks follow the first run before it pauses.
- Select a card for its details and the agent's result. Drag cards between columns, or change the column in the card.
- Ask from the workspace page to have the agent plan the work: it can add cards to this board.

What the agent can do in the folder:

- It works there only for messages and cards from the workspace page, its board or pages under it.
- File changes are made directly, without an approval step, so use a folder under version control. With **Apply the agent's changes automatically** off, the folder is read-only for the agent.
- **Claude Code** gets file tools only (read, search, edit and write; no commands). `--restricted` keeps them inside the folder and ignores the project's own settings and hooks. `.env`, `.pem`, `.key` and `.auth-token` files are denied. It needs a Claude Code version with `--restricted`.
- **Codex** runs in its `workspace-write` sandbox: it can run commands and change files in this folder only, with no network. Its sandbox does not limit reading, so it can read other files your account can read, including `.env` files.
- File contents go to the agent's model provider as they are. Confidential pages and hidden words are protected in pages, not in files.
- Notewii refuses your home folder as a whole, hidden folders in it, `~/Library` and its own data folder.

## Connect your own agent session

The in-app runner above needs no agent configuration: it passes Notewii's MCP bridge to each run. Use the options below only when you want to drive Codex yourself from a separate session. Keep the app running in both cases.

- **From a clone:** the repository includes a project-scoped Codex MCP configuration at `.codex/config.toml`. Codex loads it only for a trusted project ([configuration details](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)). Open the repository in a trusted Codex session and reload the session once.
- **From an installed package:** register the bridge in your Codex user configuration once:

```sh
npm install -g notewii
notewii setup-codex   # same as: codex mcp add notewii-local -- notewii mcp
```

Restart or refresh Codex, add a task to the local queue in the app, then paste the prompt from **Copy handoff prompt**. The tools are:

| Tool | What it does |
| --- | --- |
| `get_next_task` | Claims one queued task and returns its note plus the note's connected context. |
| `get_note_context` | Returns a note's neighbourhood with relationship paths and ids to cite. |
| `search_connected_context` | Keyword search that returns matching notes and their nearby graph paths. |
| `propose_note_update` | Creates a pending proposal with a rationale and graph-verified citations. |
| `propose_new_page` | Proposes a new page, optionally inside the page the message came from. |
| `propose_database_change` | Proposes a new database, or columns and rows in the database the message came from. |
| `record_task_result` | Records a bounded outcome and checks for the task. |

The tools cannot edit a note or approve a proposal. Review proposals in **Needs your approval**, where each citation shows the path that connects it to the note.

This connects a local MCP process to the local app. **It does not guarantee that model inference is local.** Codex and Claude Code use the model provider configured in their own settings; that provider may receive the prompt and returned context. For a fully offline workflow, configure a local model provider first. The app itself has no cloud API, account, telemetry or hosted database.

## How data moves

```text
You ── edit/search/review ──> Notewii Local UI
                                 │ loopback HTTP
                                 ▼
                         Local API + one Relate writer
                                 ▲
                                 │ loopback HTTP
Codex MCP process ── scoped tools┘
        │
        └── model traffic follows your Codex provider settings
```

The HTTP API binds to loopback and answers only loopback `Host` values, which blocks DNS-rebinding pages. It limits request bodies, allows only the local UI origins, bounds text fields and parameterizes graph queries. Note edits, task creation and approvals require the app's browser `Origin`, so the MCP bridge and agent API calls cannot self-approve. This is a guard against accidental or tool-driven bypass, not authentication: a malicious process running as the same user could forge headers or read the database file. The app is intended for one trusted user on a trusted device. The Relate file is local application data; protect the device and its backups accordingly. Do not open this same writable file from a second process while Notewii Local is running.

## Demo

Run `npm run dev -- --demo` (or `npx notewii --demo`) so the sample graph is loaded. The interface is in English or Japanese; switch in **Settings** at the bottom left.

1. Open **A review trail people can trust**. Under the page, **Connected pages** shows *Field notes: offline capture*, connected through the decision both follow.
2. Press ⌘K and type `offline`. The matching page appears as you type, and under **Connected pages** Relate adds *A review trail people can trust*, which does not contain the word but follows the same decision.
3. Open **Needs your approval**. The sample proposal cites the decision and check and lists the related notes an approval may affect. Approve or reject it.
4. Create a page with the page icon next to **Pages** and write `[[A review trail people can trust]]`. Pages are Markdown: click the text to edit, click away to see it formatted. The link becomes a `LINKS_TO` relationship and the page appears under the target's connected pages.
5. Create a database with the table icon. Add rows, set a status, and link a row to a note in **Related notes**: that is a `RELATES_TO` edge, so the row and the note now show up in each other's connected pages.
6. Choose Codex or Claude Code in the agent panel and send a message about the open note. The agent runs on this device with the page's connected context; its change is applied automatically (turn that off in Settings to approve each one).
7. Open a database page and ask the agent, for example, to add a column and fill it in, or ask from any page to make a new database of something. The agent proposes the columns and rows (`propose_database_change`) and Notewii creates them.
8. Ask for a new page, for example “make a packing list as a page inside this one”: the agent proposes a new page (`propose_new_page`). What it does follows the message: a question gets an answer; a change, a new page or a database becomes a change it is allowed to make only on the page you sent it from.

## Reuse and AI disclosure

This hackathon project reuses the author's Notewii name, icon, visual language and privacy-first notebook direction, then adapts the interface and adds a new local Relate graph and MCP review workflow. The earlier Notewii app and its source are licensed under Apache-2.0; this repository retains that license. Tailagent's local-agent coordination concept informed the product direction, but no Tailagent source code is included. OpenAI Codex and Anthropic Claude Code assisted significantly with implementation, review and documentation; the author is responsible for the code, licenses and submission.

## License

Apache License 2.0. See [`LICENSE`](LICENSE).
