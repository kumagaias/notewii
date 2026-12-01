# Open decisions

These items need an owner decision or further evidence before the final submission.

1. **Local model for the demo:** Which model runtime and model should run on-device? Ollama is installed, but its server was stopped during the handoff and no model was confirmed. Codex is installed, but its active model/provider has not been verified as local.
2. **How live must the agent be?** The local app works without an agent and includes a fictional pending proposal. Decide whether the submission/demo requires a real MCP-driven Codex run or whether the graph and human-review workflow are the main demonstration.
3. **Project naming:** Keep “Notewii Local” for continuity or choose a distinct contest title. Disclose the earlier Notewii work either way.
4. **Seed data:** The tracked `data/notewii.rl` should contain only the fictional demo graph. Decide whether to keep it as a judge-ready starter or create it at first launch and track only its seed script.
5. **Public GitHub release:** The current repository is private and empty upstream. Review all files and generated data, then explicitly approve changing visibility and adding the required `relate` topic.
6. **AWS DNS cleanup:** The shared `kumagaias.com` hosted zone contains two Notewii records. The GCP project is already pending deletion, so these records will no longer point to a working app. A reviewed Terraform plan showed exactly two record deletions; decide whether to apply it. The shared hosted zone and its monthly charge would remain.
7. **GCS soft delete:** The exact shared-state object generations were removed, but Google Cloud Storage retains their soft-deleted versions until the reported hard-delete time. Confirm permanent deletion after that retention period if needed.
