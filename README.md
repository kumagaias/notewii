# Notewii Local

**A quieter place for notes, with a review trail for local coding agents.** Notewii Local stores notes and their connected evidence, decisions, tasks and checks in a single Relate graph on your device. An agent can search connected context and propose a change. A person reviews and approves it before the note changes.

## Why Relate

Related facts are useful only when their source is visible. Relate stores the note and its relationships together, so a task can retrieve a bounded path through evidence and decisions instead of sending an entire notebook to an agent. This project uses Relate's **single-file Node.js mode**. The local API is the only process that opens the writable database; the MCP bridge calls that API instead of opening the file a second time.

## Try it locally

Requirements: Node.js 18 or newer. The included `.tool-versions` selects Node 26.13.1 with mise.

```sh
npm install
npm run dev
```

Open <http://127.0.0.1:5173>. The API listens on `127.0.0.1:4174`. On first launch it creates `data/notewii.rl` and seeds a small fictional workspace. Notes you create or edit are saved in that file and remain after restart. The sample includes an evidence-linked task and a pending proposal so the review flow is ready to explore.

```sh
make test
```

## Connect a coding agent

Keep the app running. From this project folder, add the MCP bridge to Codex:

```sh
codex mcp add notewii-local -- node "$PWD/server/mcp-stdio.mjs"
```

Restart or refresh Codex, then ask it to use Notewii Local's MCP tools. The tools can claim a task, search connected context, record a bounded result and create a pending note proposal. They cannot directly edit a note or approve a proposal. Review proposals in **Needs your approval**.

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

The HTTP API binds to loopback, limits request bodies, allows the local UI origins, bounds text fields and parameterizes graph queries. The Relate file is local application data; protect the device and its backups accordingly. Do not open this same writable file from a second process while Notewii Local is running.

## Demo

1. Open **A review trail people can trust** and follow its graph links to the decision, evidence and restart check.
2. In the right panel, search for `offline capture` and inspect the connected evidence and decision.
3. Open **Needs your approval**. Compare the current note with the proposed update, then approve or reject it.
4. Create a note with **+**, edit it and save. Restart the app to show that the content persists locally.
5. Optionally connect Codex and have it use the MCP tools to propose a new change.

The recorded demo should show the app and the Relate-backed relationships. See [`docs/demo-script.md`](docs/demo-script.md) for a timed 90-second narration.

## Reuse and AI disclosure

This hackathon project reuses the author's Notewii name, icon, visual language and privacy-first notebook direction, then adapts the interface and adds a new local Relate graph and MCP review workflow. The earlier Notewii app and its source are licensed under Apache-2.0; this repository retains that license. Tailagent's local-agent coordination concept informed the product direction, but no Tailagent source code is included. AI tools assisted with implementation and documentation.

## Submission readiness

The repository still needs a public GitHub release with the `relate` topic and a submitted 1–2 minute demo video. The official rules require the repository to stay public through judging and the winner announcement on December 17, 2026. The owner's earlier public-release instruction applies after final content and secret review. The deadline and remaining checks are listed in [`docs/submission-checklist.md`](docs/submission-checklist.md); unresolved product decisions are in [`docs/open-decisions.md`](docs/open-decisions.md).

## License

Apache License 2.0. See [`LICENSE`](LICENSE).
