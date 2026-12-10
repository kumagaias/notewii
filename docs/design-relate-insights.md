# Design — Relate insights and distribution (December 10, 2026)

**Status:** implemented on `feat/relate-insights` (F1–F7). F8 and F9 are not implemented.

## Goal

Add demo-worthy features that answer **"why Relate?"**: questions that are natural as graph traversals and awkward as document or SQL lookups, running in-process from one local file. Then make the app easy for judges and users to run.

Priority scale: **High** = central to the Relate story in the demo; **Medium** = makes the graph story usable or verifiable; **Low** = nice to have. Medium and higher are implemented; Low is recorded only.

## Proposals

| # | Feature | Priority | Why it needs a graph (and Relate) |
| --- | --- | --- | --- |
| F1 | **Impact preview before approval.** The review card lists other notes reachable from the target note within three relationships through a decision, evidence, check or link, with the connecting items. | High | A multi-hop question ("what else depends on what this note depends on?") is one variable-length path query. In SQL it is a recursive CTE over a polymorphic edge table. |
| F2 | **"How are these connected?"** Pick any other note and see the shortest chain of relationships between it and the current note. | High | `shortestPath` with a path predicate that excludes hub nodes. There is no compact relational equivalent. |
| F3 | **Evidence gaps.** A "Gaps" view lists decisions with no supporting evidence, decisions with no validating check, and notes with no evidence within two relationships. Each gap can become an agent task ("find evidence for…"). | Medium | Detecting a missing pattern (`NOT EXISTS { … }`) over paths is a graph pattern query. This turns the graph into a to-do list for the agent. |
| F4 | **Add evidence, decisions and checks from a note.** A small form adds an `Evidence` (`GROUNDED_IN`, optionally `SUPPORTS` a connected decision), a `Decision` (`FOLLOWS_DECISION`) or a `Check` (`VALIDATES` a connected decision). | Medium | It lets the demo grow the graph live: after a gap is filled, the gap disappears and the graph updates. |
| F5 | **"Relate query" disclosure.** Each insight panel can show the exact Cypher it ran. | Medium | Makes the Relate usage visible in the demo and in the UI, with no other explanation needed. |
| F6 | **Note provenance.** A note shows its review history: each approved or rejected proposal, who created it, its citations, and when. | Medium | Lineage is a path: `ReviewDecision → Proposal → Note` plus `CITES`. |
| F7 | **One-command local run.** A `notewii-local` CLI starts one loopback server that serves the built UI and the API on one port, plus `notewii-local mcp` for the MCP bridge. It runs today as `npx github:kumagaias/notewii` and later as `npx notewii-local` if the package is published. | Medium | Relate is embedded (in-process, no server), so the whole app ships as one Node package with a platform-native library picked by npm. |
| F8 | Whole-graph explorer, Cypher/JSON export | Low | Not needed for the story. |
| F9 | Semantic search with `CypherVector` | Low | Needs an embedding model; out of scope for a local-only demo. |

## API

All new reads are `GET` and return `{ …, cypher }`, where `cypher` is the static query text (parameters are never interpolated).

| Route | Store function |
| --- | --- |
| `GET /api/notes/:id/impact` | `noteImpact(noteId)` → `{ notes: [{ id, title, depth, via: [{ type, title }] }], cypher }` |
| `GET /api/notes/:id/path?to=:otherId` | `connectionPath(fromId, toId)` → `{ found, steps: [{ id, type, title }], relationships: [type], cypher }` |
| `GET /api/gaps` | `graphGaps()` → `{ decisionsWithoutEvidence, decisionsWithoutChecks, notesWithoutEvidence, cypher }` |
| `GET /api/notes/:id/history` | `noteHistory(noteId)` → `{ entries: [{ decision, reason, createdAt, proposalTitle, citations }], cypher }` |
| `POST /api/notes/:id/knowledge` (human route) | `addKnowledge({ noteId, kind, title, text, decisionId })` |
| `POST /api/gaps/tasks` (human route) | `createTask` with a generated prompt for one gap |

`noteContext` already returns `cypher`-free data; F5 adds `cypher` to it as well.

## Data model additions

- `Evidence {id, title, quote, createdAt}`, `Decision {id, title, summary, createdAt}`, `Check {id, title, result, createdAt}` created from the UI.
- `(note)-[:GROUNDED_IN]->(evidence)`, `(evidence)-[:SUPPORTS]->(decision)`, `(note)-[:FOLLOWS_DECISION]->(decision)`, `(check)-[:VALIDATES]->(decision)`. These match the seed's existing types.

## Distribution (F7)

| Option | Effort | Notes |
| --- | --- | --- |
| **`npx github:kumagaias/notewii`** | Low | Works without publishing. npm installs dev dependencies to run the `prepare` build for git installs. |
| **`npx notewii-local` (npm registry)** | Low once F7 exists | The name is free on December 10. Publishing needs the owner's npm login and is public and irreversible in practice, so the owner decides. `npm pack` is verified locally. |
| Desktop app (Electron/Tauri) | High | Not worth it before the deadline. |
| Docker image | Medium | Hides the "single local file" story behind a container; skip. |

Recommendation: F7 with the git `npx` path documented now, and npm publishing left to the owner.

Single-port mode: the server serves `dist/` with a fixed MIME map, rejects paths outside `dist/`, sets `Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'` and `X-Frame-Options: DENY`, and adds its own port to the allowed `Origin`/`Host` lists. `npm run dev` keeps the Vite workflow.

## Security considerations

- New write routes are human routes (browser `Origin` required). Agent tools stay unchanged except for read-only insight tools that already exist.
- `kind` is an allowlist; labels and relationship types are never built from input. Query parameters are bounded (`to`, `noteId` ≤ 120 chars) and only parameterised.
- Path and impact queries have fixed maximum depths (6 and 3) and result limits.
- The static server must not follow symlinks out of `dist/`, must not list directories, and must return 404 for dotfiles.
- The CLI binds to `127.0.0.1` only and prints the URL; it never opens the network.

## Out of scope

Authentication, multi-user sharing, and cloud sync.

## Design review outcome

| Review finding | Resolution |
| --- | --- |
| Gap task route must be a human route | `/api/gaps/*` and `/api/notes/:id/knowledge` require the app `Origin`; tested. The server builds the prompt from an allowlisted gap type and resolves the note itself. |
| Gap → agent task cannot close a gap by itself | The demo closes gaps with F4; the agent task asks for a cited proposal. Agent-created evidence remains out of scope. |
| Single-port origin and host must use the real port | Derived from `server.address().port`; the dev origin is refused in single-port mode; tested. |
| Static serving should be an allowlist | `buildStaticIndex` maps URL to file at startup (lstat, no symlinks or dotfiles, GET/HEAD only); tested. |
| Packaging details | `bin`, `files`, `engines`, `prepare`; verified with `npm pack` and a tarball install. `private: true` stays until the owner decides to publish. |
| `npx` is a poor MCP command | README documents `npm install -g github:…` and then `notewii-local mcp`. |
| Impact should not run through tasks | The impact path follows knowledge relationship types only. |
| CSP without `'unsafe-inline'` | The strict CSP shipped; the browser flow reported no violations. |
| Provenance (F6) is Low for the demo | It was kept because it is small and shows the approval landing in the graph. |

## Code and security review outcome

The review found no High findings. Both Medium findings are fixed: a malformed request URL could crash the server (now HTTP 400, with a regression test), and impact and context queries sorted every path before applying the limit (they now use typed relationships and a bounded `LIMIT`, and sort in JS). Most Low findings are fixed too:
- Knowledge can attach only to decisions directly related to the note.
- History rows carry ids, and citations are `DISTINCT`.
- Panels refresh when note text changes.
- Double-submit guards, and sibling React keys made unique.
- Gap prompts JSON-quote titles.
- The MCP URL follows `NOTEWII_PORT`, and shutdown closes idle connections.

Still documented rather than fixed: read routes are open to local processes, and the `Origin` check is not authentication.
