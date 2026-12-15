# Next-agent handoff

Resume from the latest commit on `integration/manus-unified-v7`; do not create a new branch or rebuild the portal.

## Completed milestone

- `server/index.js`: owner token scope, service-vs-owner emergency-stop authorization, missing-primary backup recovery, persistent `tasks` registry, task validation and OpenAPI additions.
- `server/test-quality-gate.js`: real-mode service `403` / owner `200`, backup recovery preserving previous projects, task registry regression and corruption fail-closed coverage.
- `v6/assets/js/app.js`: dashboard clock, Persian calendar navigation/selection/editor, shared `S.tasks` creation path, optional Quick Capture project/category/assignee.
- `v6/assets/css/portal.css`: scoped responsive dashboard tools styling.

## Verification

```bash
node --check server/index.js
node --check server/test-quality-gate.js
node server/test-quality-gate.js
# QUALITY_GATE_PASS
git diff --check
```

The dashboard screenshot is at `/home/ubuntu/work/milad-v7/artifacts/screenshots/dashboard-main.png`.

## Important boundaries

The dashboard is the main `#/` entry page; do not create a separate homepage. Keep visual changes reversible until final owner references arrive. Sara Live remains a truthful route/link only: do not claim provider or Windows-companion integration without an authorized runtime test. Do not import private data, call paid providers, deploy production or merge main.

Remaining risks are real identity-provider integration, TLS/secret management, encrypted private storage, multi-process locking, native companion tests and provider availability. Before the next milestone, inspect the current diff, rerun the quality gate, then add only evidence-backed integration work.
