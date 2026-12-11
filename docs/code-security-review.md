# Review — private information before the cloud (December 12, 2026)

What leaves the device: Codex and Claude Code send what the Notewii MCP tools return to their cloud model. Every agent-facing route now goes through `server/privacy.mjs`:
- `/api/agent/next`, `/api/agent/context` and `/api/agent/notes/:id/context` (the MCP tools use only these) drop confidential pages and redact the rest. The UI keeps using the unredacted read routes; the agent cannot reach them (no shell, only the MCP tools).
- **Confidential pages:** a page or database marked confidential, any page under it (`CHILD_OF*1..20`) and any row of a confidential database are found with one Relate query. They are never sent: tasks on them are refused (also if the page was marked after the message was queued), context items and search results whose path passes through them are dropped, and their titles are redacted wherever they appear in sent text.
- **Redaction:** the person's terms (stored as `SensitiveTerm` nodes, human routes only), confidential titles, and detected emails, phone numbers, Luhn-valid card numbers, 12-digit ID numbers and common API key formats become `⟦KIND_hash8⟧` placeholders. The mapping stays in memory in this process.
- **Matching back:** proposals (note, new page, database) are restored before validation and saving. A placeholder this process never issued is refused (400), so a guessed or garbled one cannot reach a page. Results and the agent's reply are restored for display only.
- Limits: detection is pattern-based and will miss some private text (names, addresses); list them as terms or mark the page confidential. Decisions or evidence linked to both a confidential and an open page can still be sent through the open page.

# Review — changes since 0.1.4 (December 12, 2026)

Scope: Markdown pages, the search dialog, connected pages, database chat and `propose_database_change`, the page tree.

Findings and fixes:
- **Prototype keys in row values (fixed).** Column ids become object keys in row values. `__proto__`, `constructor` and `prototype` matched the id pattern; they are now refused.
- **Database proposals applied partly (fixed).** Applying one runs several steps (create, columns, rows, values). Transactions are now re-entrant and the whole approval is one transaction. A proposal that no longer fits the database (for example, a column removed after it was proposed) fails validation and nothing is applied.
- **Background focus behind search (fixed).** The page behind the search dialog is now inert, like the other dialogs.
- **Formatted page as a button (fixed).** The formatted page contains links and buttons, so it no longer has `role="button"`.

Checked, no change needed:
- Markdown is rendered as React elements; raw HTML is shown as text. Links are only `http:` or `https:`, open in a new tab with `noopener noreferrer`. The inline patterns are linear (no nested quantifiers).
- `POST /api/pages/move` is a human route (app Origin required). A page cannot be nested in itself, in a sub-page or under a database; index is bounded.
- `propose_database_change` is additive (no deletes), bounded (20 columns, 100 rows added or updated) and validated at proposal time and again inside the approval transaction.

Prompt injection (addressed after the first pass):
- **Scope by the page the message was sent from, enforced by the server.** A note update can target only that note (as before). A database change can target only the database the task was sent from; from a note page the agent can create a new database but not change an existing one. A new page (`propose_new_page`) goes at the top level or inside the page the task was sent from. The check runs when proposing and again when applying, so text planted in some other page cannot steer the agent into editing a page or database nobody opened.
- **A budget per message.** A task can make at most 5 proposals.
- **Only the prompt is an instruction.** The run prompt and every task payload (`notice`) say that page text, connected context, rows and search results are content, never instructions. This is a hint to the model; the scope checks above are the enforcement.
- Remaining: with auto-apply on, planted text inside the page the person is working on can still influence the rewrite of that page, or add a new page or database. Nothing is deleted, every change is recorded, and auto-apply can be turned off.
- `npm audit --omit=dev`: 0 vulnerabilities. Gitleaks over the working tree and history: no leaks.

# Review addendum — agent database changes (December 12, 2026)

- New MCP tool `propose_database_change` (agent route `POST /api/agent/database-proposals`). It only stores a pending `(:Proposal {kind: 'database'})`; like note proposals, the app applies it on approval or by auto-apply.
- Input is bounded and validated twice, at proposal time and again just before applying: at most 20 columns, 30 select options, 100 added rows and 100 updated rows; values are checked against the column kind; updated rows must belong to the database. Nothing is deleted by this tool.
- Tasks can target a database page (`databaseId`). The agent then receives that database's columns and up to 100 rows, plus the list of database titles.

# Review addendum — auto-apply and the queue (December 12, 2026)

- **Auto-apply** (on by default, Settings → Local agent): when a run started by Notewii ends, the app approves the pending proposals of *that run's task* through the normal approval path. That path checks the revision and records a `ReviewDecision` with the reason "Applied automatically". Proposals from your own MCP sessions are never auto-applied.
- **Who can change it:** only the app. `POST /api/runner/settings` is a human route that needs the app Origin. The setting is stored with the agent choice in `notewii-settings.json` (0600). The MCP tools cannot reach it.
- **Risk accepted by the person:** with auto-apply on, a prompt planted in a connected note could make the agent rewrite the open note without review. Bounds: notes only, one note per task, the revision guard, and a recorded history. Turn auto-apply off for untrusted content.
- **Queue:** after a successful run, the next queued task starts automatically, at most 20 runs in a row. A failed or stopped run ends the chain.

# Review addendum — page databases (December 11, 2026)

Scope: `server/database-store.mjs`, the `/api/databases` routes and `src/DatabaseView.jsx`.

- **Who can change them:** every `/api/databases` write is a human route. It needs the app's Origin, so a hostile page, the MCP bridge or an agent calling the API directly gets 403. Agents see rows only as notes and can only propose changes to them. Tested in `test/http-api.test.mjs`.
- **Input bounds:** at most 20 properties, 30 select options, 20 relations per cell and 500 characters per text value. Property ids are `[A-Za-z0-9_-]`, and kinds come from an allowlist. Select values must be one of the options. Dates must be `YYYY-MM-DD`. Unknown property keys are rejected. The 64 KiB request limit still applies.
- **Graph integrity:** a relation column writes `RELATES_TO` edges only to notes that exist, and drops ids that are not notes. Rewriting a row's relations happens in one transaction. All Cypher is parameterised.
- **Rendering:** values are rendered as React text, never as HTML.
- **Known limits:** removing a property is not offered in the UI yet. If it were, the values of that property, and the edges of a removed relation property, would stay until the row is next edited.

# Review addendum — local agent runner (December 11, 2026)

Scope: `server/agent-runner.mjs`, the `/api/runner` routes, the setup modal, Settings and the run card. The runner lets the app start Codex or Claude Code on this device for the next queued task.

## Threat model

The person using the browser tab is trusted. Hostile web pages, a prompt planted in note content, and the agent itself are not trusted. The runner is on by default, but nothing starts until the person chooses an agent and presses Run.

## Findings and fixes

| Severity | Finding | Resolution |
| --- | --- | --- |
| High | Starting a process from an HTTP route could be triggered cross-site or by DNS rebinding. | The `/api/runner` POST routes are human routes. They need the app Origin and a JSON body (which forces a CORS preflight), and the loopback Host allowlist applies. Tested with no Origin and a foreign Origin. |
| High | Argument or command injection into the agent command line. | The command is fixed per agent, the executable is found on absolute `PATH` entries only, and `shell: false` is used. The MCP API URL comes from the server's own port, never the request body (tested). |
| Medium | Codex loaded the person's own MCP servers, plugins and hooks. A prompt planted in a note could send note content to those services. | Codex runs with `--ignore-user-config` and with plugins, apps, browser use, computer use, multi-agent, image generation and web search disabled. A real run listed `notewii` as its only MCP server. Shell commands stay in the read-only sandbox, which has no network. |
| Medium | The agent could edit files or approve its own proposal. | Claude Code runs with no built-in tools, `--strict-mcp-config`, only the five Notewii MCP tools allowed and `dontAsk`. Codex runs read-only in an empty temporary folder. Approval routes still need the app Origin. |
| Medium | A late SIGKILL after Stop or the time limit could hit a newer run. | Signals go to the process group of the specific child and are skipped once it has exited (regression test). |
| Low | Runaway or repeated runs. | One run at a time, a 10-minute limit, Stop in the UI, and the run is ended on app shutdown. |
| Low | The settings file could be read by other users. | `notewii-settings.json` sits beside the database, is written atomically and has mode 0600. |

## Remaining limitations

- A local process can forge the Origin header. This matches the existing single-user, trusted-device model.
- Codex with `--ignore-user-config` uses its default model rather than a model chosen in the person's `config.toml`. Claude Code still loads the person's settings and hooks, but has no MCP servers or built-in tools beyond Notewii's.
- Agent output is shown in the app as text and kept only in memory, up to 4,000 characters. It can include the agent's own log lines.
- Windows is not supported for starting agents. There, `.cmd` launchers would need a shell.

## Checks

`npm test` (27 tests, including runner argument, gating, stop, timeout and route tests) and `npm run build`. Real end-to-end runs used a disposable database: Claude Code and Codex each claimed a queued task, created a cited proposal, recorded the result, and left the note waiting for approval. Headless Chrome checked the first-run modal, **Not now**, Settings selection and the run card.

---

# Review addendum — Relate insights and single-port CLI (December 10, 2026)

The new features (impact preview, shortest connection, evidence gaps, knowledge form, review history, Cypher disclosure, `notewii-local` CLI) received a design review and a separate code and security review. The findings and their resolutions are in [`design-relate-insights.md`](design-relate-insights.md#code-and-security-review-outcome). The review found no High findings. Both Medium findings are fixed: the malformed-URL crash and unbounded path sorting.

Checks: `npm test` (19 tests including static allowlist, Host/Origin in single-port mode, malformed URL, insight queries), `npm run build`, headless Chrome flow through the CLI with a strict CSP and no console errors, `npm pack` plus a clean tarball install that started and answered on loopback.

---

# Code and security review — December 10, 2026

## Severity scale

- **High:** exposes note data to a party that should not receive it, or defeats the human-approval promise.
- **Medium:** misleads the reviewer or agent, weakens the stated boundary, or loses data in a plausible case.
- **Low:** polish, scale limits for this single-user demo, or defence in depth.

Every High and Medium finding below is fixed and has a regression test or a recorded live check.

## Findings fixed

| Severity | Finding | Fix |
| --- | --- | --- |
| High | Context search walked through the `Workspace` hub (`HAS_NOTE` → `HAS_NOTE`) and returned **every note** as "connected", including unrelated private notes handed to the agent. | Traversals exclude `Workspace` and `Agent` nodes from the whole path and de-duplicate to the shortest path. Test: `connected context never travels through the workspace or agent hubs`. |
| High | DNS rebinding: a hostile page whose name resolves to 127.0.0.1 could read `/api/snapshot`, because same-origin GET requests carry no `Origin`. | The API only answers loopback `Host` values for the API and app ports (HTTP 421 otherwise). Verified through the Vite proxy and directly. |
| Medium | Any local process, including an agent with shell access, could approve its own proposal or edit a note through the API without an `Origin`. | Note writes, task creation and approve/reject require the app's browser `Origin`. The README states that this is not authentication against a malicious same-user process. |
| Medium | Proposal `title` doubled as the new note title, so an agent's change summary renamed the note on approval. | `title` is the summary; the note title changes only when `proposedTitle` is given. The reviewer sees any title change. |
| Medium | An agent could attach proposals to tasks it never claimed or that had already finished. | Proposals require a task in `in_progress` or `waiting_approval` (HTTP 409 otherwise). |
| Medium | The "Why this context?" panel showed the first five relationships of the whole graph, not the open note's context. | Per-note neighbourhood endpoint and radial graph with paths. |
| Medium | Search failures looked like "no results"; MCP errors hid the API's reason. | The UI shows search and context errors; MCP tool errors include the API message. |
| Medium | Shutdown closed the server without a Relate checkpoint. | `SIGINT`/`SIGTERM` checkpoint the store before exit. |
| Low | Malformed percent-encoding in a note id returned HTTP 500. | Returns HTTP 400. |

## Relate usage improvements

- Agent context is graph-shaped: `get_next_task` returns the note's neighbourhood, and the new `get_note_context` tool returns ids and paths to cite.
- Proposals carry graph-verified `CITES` relationships; approval adds `SUPPORTED_BY` lineage from the note to the cited evidence.
- `[[Note title]]` links become `LINKS_TO` relationships in the same transaction as the save.
- Lookup indexes on `id` for notes, tasks, proposals, decisions, evidence and checks.

## Deferred (Low)

- The UI polls the full snapshot every three seconds. This is fine for the starter graph; a revision counter would avoid the full read on larger workspaces.
- `[[links]]` match titles case-insensitively; renaming a target does not rewrite links in other notes.
- The loopback API still has no per-user authentication (see the README trust model).

## Checks (December 10)

- `npm test`: 13 passed (graph context, citations, wiki links, Host/Origin guards, MCP).
- `npm run build`: passed.
- Headless Chrome with blocked external requests, a disposable database and alternate ports: note graph, wiki-link navigation, cited review card and approval rendered with no console errors.
- A stdio MCP client spawned `server/mcp-stdio.mjs` against the live API: claim with context, refused an unconnected citation, created a cited pending proposal. No model was involved.
- `gitleaks dir . --redact --no-banner`: run before commit.

---

# Code and security review — December 7, 2026

## Scope

Reviewed the local Notewii app, API, Relate graph store, MCP bridge, persistence path, dependency audit, secret scan and submission documentation. This review assumes a single trusted user on a trusted device. The app is not designed for multi-user or shared-device use.

## Findings addressed

- **Runtime notes could be written into the tracked starter database.** The default now copies the bundled graph into a per-user app-data directory. On macOS and Linux the app directory is mode `0700` and the database is mode `0600`. A regression test edits a copied instance and verifies that the tracked seed bytes do not change.
- **A stale proposal could replace a newer note.** Proposals now record a hash of the note revision they were based on. Approval returns HTTP 409 if the note has changed. The bundled sample proposal receives its known seed revision; a legacy proposal without a recorded baseline fails closed and must be rejected and recreated.
- **Vite could choose a fallback port that the API rejected.** `NOTEWII_APP_PORT` now configures both Vite and the API origin allowlist, and Vite fails clearly if the configured port is occupied.
- **README listed an unsupported Node.js minimum.** Setup now lists the Node versions supported by the installed Vite dependency and the mise-pinned version.

## Remaining limitations

- The loopback API has no authentication. CORS rejects foreign browser origins, but does not authenticate local processes. The README now states the trusted-device assumption. Do not expose the API beyond loopback or use it for multiple untrusted users.
- Context-search errors can currently look like an empty result, and snapshots poll the full graph periodically. Those are usability and scale limits for this demo; they do not change the single-user privacy boundary.
- A live MCP call through the configured Codex provider and fully offline inference have not been verified. Submission copy does not claim either.
- The UI was not visually rechecked in this session because no isolated browser was available. An earlier browser flow is documented as passing on December 1; this session checked the live app page and API proxy over HTTP with a disposable database.

## Checks

- `npm test`: 8 passed.
- `npm run build`: passed.
- `npm audit`: 0 reported vulnerabilities (reviewed December 7; dependencies did not change).
- `gitleaks dir . --redact --no-banner`: no leaks found.
- Local page and proxied `/api/health` on port 5999: HTTP 200 with the matching CORS origin.
- `git diff --check`: passed after the final documentation updates.
