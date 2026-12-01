# 2026-12-01 — Local-first Relate reuse

## Goal

Retire the Notewii cloud deployment, preserve a candid retrospective in Downloads, and reuse the notebook direction for a local-first Relate hackathon project.

## Progress

- GCP project `s-notewii` is in `DELETE_REQUESTED`; dedicated runtime resources and dedicated state bucket were removed. Exact shared Terraform state object generations were deleted but remain in GCS soft-delete retention until the provider's hard-delete time.
- AWS Route 53 has two remaining Notewii records in a shared hosted zone. An isolated Terraform plan showed exactly those two records would be deleted; no AWS mutation has been applied pending the cleanup skill's final exact-target confirmation.
- Created a clean checkout at `notewii-local` from the empty private GitHub repository. Kept the old source and submission material out of the new repo.
- Implemented a single-file Relate graph, loopback API, scoped MCP bridge, connected-context search, task/proposal workflow and human approval.
- Added manual note creation (persisted only when saved) and editing, selection persistence across reloads, API validation and automated graph/API/MCP tests.
- Added README, a timed demo guide, submission checklist and open decisions. The tracked graph file will be generated from synthetic sample data.
- Headless Chrome uncovered a missing selection restore and a task status left at `waiting_approval` after approval. Both were fixed: note selection persists locally, approval completes its task, and rejection blocks it.
- The global pre-commit hook requires a staged root `Makefile` with a `test` target and runs `make test`; added that target to run tests and production build.

## Decisions and constraints

- The app itself calls no cloud service. Codex model traffic follows user configuration and may still leave the device.
- The local API process is the only writable Relate database opener. MCP tools proxy through the API to preserve the single-writer rule.
- Reuse Notewii UI/brand and disclose prior work; Tailagent code is not copied.
- Keep hand-written files under 500 lines. Exclude secrets, `submission/` and environment files. Run tests/build/Gitleaks before commit.
- Do not make the repository public before final content review and explicit owner approval.

## Checks

- Node 26.13.1 and npm 11.20.0 are already installed via mise.
- `npm install` completed; npm reported zero known vulnerabilities. It noted an unapproved optional dependency install script for `koffi`; the platform Relate library package is present and the script was not run.
- `npm ci` completed and reported zero known vulnerabilities. npm warned that optional `fsevents` and `koffi` install scripts were not allowed; no scripts were run, and Relate's prebuilt macOS native package worked.
- `npm test`: 4 tests pass (Relate graph workflow, input bounds, API handler/CORS and MCP tool protocol).
- `npm run build`: passed on Vite 8.4.0.
- `make test`: passed, including the repository pre-commit gate.
- Isolated headless Chrome passed: graph context visible, note created/edited and restored after reload, sample proposal approved, note changed and task status became `succeeded`. Browser used a disposable copy of the synthetic sample graph.
- Chrome also confirmed cancelling a new draft does not create a blank note.
- Gitleaks staged scans found no leaks, including the Makefile and final history/docs.
- Initial code commit `2ca5146` was pushed to `main`. `kumagaias/notewii` is public with the `relate` topic and a clean public clone passed `npm ci` and `make test`.

## Next steps

1. Commit the final public-status documentation update after another Gitleaks scan.
2. Finalize the Japanese retrospective and copy it to Downloads.
3. Present exact Route 53 targets for the user's final yes/no before applying AWS DNS destruction.
