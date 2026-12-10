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
