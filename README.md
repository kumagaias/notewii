# Notewii Local

**A quieter place for notes, with a review trail for local coding agents.** Notewii Local stores notes and their connected evidence, decisions, tasks and checks in a single Relate graph on your device. An agent can search connected context and propose a change. A person reviews and approves it before the note changes.

## Why Relate

A note is only trustworthy when you can see what it rests on: the decision it follows, the evidence behind that decision, the check that validated it. These are **relationships**, and the questions a reviewer or an agent asks are **path questions**:

| Question in the app | Why it is a graph question | Relate query shape |
| --- | --- | --- |
| *Why this context?* What is this note connected to? | Mixed node types at different distances, with the path to each | `(note)-[*1..3]-(context)` with a hub-free path predicate |
| *How is this connected to…* another note? | The shortest chain through any kind of node | `shortestPath((a)-[*..6]-(b))` |
| *If you approve, check these related notes* | Notes that depend on the same decision or evidence | Variable-length path whose middle nodes must be knowledge (`ALL(n IN nodes(p)[1..-1] WHERE …)`) |
| *Evidence gaps*: what is missing? | The absence of a pattern | `WHERE NOT EXISTS { (:Evidence)-[:SUPPORTS]->(decision) }` |
| May the agent cite this? | Is the cited node reachable from the note? | The same neighbourhood query, used as a check |

In a document store these become application-side joins. In SQL they become recursive CTEs over a polymorphic edge table. In Relate each one is a single Cypher pattern, and the app shows the exact query under **Relate query** next to every answer.

**Why Relate's single-file mode in particular:** the graph engine runs in-process from one `.rl` file. There is no database server to install, no port to open and no account. The whole notebook, including its review history, is one local file you can back up or delete. That fits a privacy-first notebook, and it lets the app ship as one npm package (`npx github:kumagaias/notewii`). The local API is the only process that opens the writable database; the MCP bridge calls that API instead of opening the file a second time.

### How the graph is used

| Feature | Graph work in Relate |
| --- | --- |
| **Why this context?** on every note | A variable-length Cypher path (`-[*1..3]-`) returns the note's neighbourhood with the relationship path to each item, drawn as a radial graph. |
| Bounded agent context | Traversals never pass through the `Workspace` or `Agent` hub nodes (`NONE(n IN nodes(path) WHERE n:Workspace OR n:Agent)`), so an agent gets a note's connected context, not every note in the workspace. |
| `[[Note title]]` links | Saving a note replaces its `LINKS_TO` relationships in the same transaction. Links and backlinks extend the context immediately. |
| Verified citations | An agent's proposal can cite up to eight decisions, evidence, checks or notes. Relate rejects any citation that is not connected to the target note. |
| Review lineage | Approval records a `ReviewDecision`, applies the change only if the note has not changed since the proposal (revision hash), and links the note `SUPPORTED_BY` the cited evidence. |

## Try it locally

Requirements: Node.js 20.19+ or 22.12+ on macOS (arm64/x64), Linux (x64/arm64) or Windows x64. Relate ships native libraries for these platforms.

**One command** (builds once, then serves the app and API on one loopback port):

```sh
npx github:kumagaias/notewii
```

Open <http://127.0.0.1:4174>. Set `NOTEWII_PORT` to use another port. Press Ctrl+C to stop; the graph is checkpointed on exit.

**From a clone** (development mode with hot reload; the included `.tool-versions` selects Node 26.13.1 with mise):

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The API listens on `127.0.0.1:4174`. If port 5173 is busy, set `NOTEWII_APP_PORT` to a free port before running the app; the Vite server and API origin allowlist use the same value. On first launch, Notewii copies the included fictional seed graph from `data/notewii.rl` into a private, per-user data directory. Your notes and edits stay there across restarts; the tracked seed file is not modified. On macOS the database is `~/Library/Application Support/Notewii Local/notewii.rl`; Linux uses `$XDG_DATA_HOME/notewii-local/notewii.rl` (or `~/.local/share/notewii-local/notewii.rl`); Windows uses `%LOCALAPPDATA%\Notewii Local\notewii.rl`. Set `NOTEWII_DB_PATH` only to a path you are comfortable using for application data. The sample includes an evidence-linked task and pending proposal so the review flow is ready to explore.

```sh
make test
```

## Connect a coding agent

Keep the app running, then add the MCP bridge to Codex. From a clone:

```sh
codex mcp add notewii-local -- node "$PWD/server/mcp-stdio.mjs"
```

Or install the command once, so the agent does not rebuild the package each time it starts:

```sh
npm install -g github:kumagaias/notewii
codex mcp add notewii-local -- notewii-local mcp
```

Restart or refresh Codex, then ask it to use Notewii Local's MCP tools (the **Copy handoff prompt** button in the app gives a ready prompt):

| Tool | What it does |
| --- | --- |
| `get_next_task` | Claims one queued task and returns its note plus the note's connected context. |
| `get_note_context` | Returns a note's neighbourhood with relationship paths and ids to cite. |
| `search_connected_context` | Keyword search that returns matching notes and their nearby graph paths. |
| `propose_note_update` | Creates a pending proposal with a rationale and graph-verified citations. |
| `record_task_result` | Records a bounded outcome and checks for the task. |

The tools cannot edit a note or approve a proposal. Review proposals in **Needs your approval**, where each citation shows the path that connects it to the note.

This connects a local MCP process to the local app. **It does not guarantee that model inference is local.** Codex uses whichever model provider is configured in the user's Codex settings; that provider may receive the prompt and returned context. For a fully offline workflow, configure a local model provider first. The app itself has no cloud API, account, telemetry or hosted database.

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

1. Open **A review trail people can trust**. **Why this context?** draws its Relate neighbourhood: the decision it follows, the evidence and restart check behind that decision, and the pending proposal. Open **Relate query** to see the Cypher.
2. In **How is this connected to…**, choose another note to see the shortest chain of relationships between them.
3. Open **Evidence gaps**. Ask the agent about a gap, or open the note and use **Add to this note's graph** to link evidence; the gap closes immediately.
4. Open **Needs your approval**. The sample proposal cites the decision and check, each with the path that connects it to the note, and lists the related notes an approval may affect. Approve or reject it, then see the note's **Review history**.
5. Create a note with **+** and write `[[A review trail people can trust]]` in it. Save: the link becomes a `LINKS_TO` relationship, and the new note now appears in the target's graph. Restart the app to show that the content persists locally.
6. Optionally connect Codex and have it use the MCP tools to propose a new change.
## Reuse and AI disclosure

This hackathon project reuses the author's Notewii name, icon, visual language and privacy-first notebook direction, then adapts the interface and adds a new local Relate graph and MCP review workflow. The earlier Notewii app and its source are licensed under Apache-2.0; this repository retains that license. Tailagent's local-agent coordination concept informed the product direction, but no Tailagent source code is included. OpenAI Codex assisted with implementation and documentation; the author is responsible for the code, licenses and submission.

## Submission readiness

The repository is public on GitHub with the `relate` topic. The official rules require it to stay public through judging and the winner announcement on December 17, 2026. A 1–2 minute demo video and the Devpost submission are still outstanding.

## License

Apache License 2.0. See [`LICENSE`](LICENSE).
