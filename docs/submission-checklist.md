# Relate hackathon submission checklist

Research checked against the [official Relate event page](https://relate.devpost.com/) and [official rules](https://relate.devpost.com/rules) on December 1, 2026.

## Requirements and status

- [x] Build a new Relate-powered project for the contest.
- [x] Include local setup/run instructions and the Relate data model in this repository.
- [x] Add the required Relate dependency and use its single-file Node client.
- [x] Document AI-assisted development and prior Notewii work reused.
- [x] Run `npm ci`, `npm test` and `npm run build` from this clean checkout.
- [x] Exercise note create/edit/reload, connected-context search and proposal approval in isolated headless Chrome.
- [ ] Publish the GitHub repository publicly and add the `relate` topic.
- [ ] Keep the repository public through judging and the winner announcement on December 17, 2026.
- [ ] Submit the Devpost entry with the public repository and a 1–2 minute demo video.
- [ ] Verify the submitter meets the official age and location eligibility terms.

## Dates

- Submission deadline: December 11, 2026 at 6:00 p.m. Pacific Time, which is December 12 at 11:00 a.m. Japan Standard Time.
- Winner announcement: December 17, 2026.

## Before public release

1. Run the rejection path in the browser too; the transaction and note-preservation behavior already pass the graph-store test.
2. Scan the exact staged files with Gitleaks; inspect the staged diff and ensure no `.env*`, `submission/`, runtime database sidecars, customer data or local config is included.
3. Decide the local-model story and whether Codex MCP is required for the judged demo.
4. Record and review a captioned 1–2 minute demo; ensure it accurately distinguishes local storage from model-provider traffic.
5. After the authorized public release, make the repository public, add the `relate` topic, and verify the public clone can install, run and build.
6. Complete the Devpost fields and disclose the prior Notewii UI/brand reuse and AI-assisted development.

The repository is currently private. Final content and secret review must pass before carrying out the owner's existing public-release instruction.
