# Next-agent handoff

Resume from the latest commit on `integration/manus-unified-v7`; do not restart from main or PR4. PR5 is already stacked on PR4. The historical G0 bundle is preserved only as local ref `integration/claude-unified-v7-recovered`; the original G1 SHA was unavailable, so commit `06797ac` is the truthful recovery commit.

The implementation remains a static dependency-free V6 application extended with V7 surfaces in `v6/index.html`, `v6/assets/css/portal.css` and `v6/assets/js/app.js`. Existing IDs, approved assets and localStorage must be preserved. The new `server/index.js` is the shared integration backend and serves the V6 app plus `/api/v1/*` from one origin. Run it from the repository root with `PORT=4173 node server/index.js`.

The verified backend slice is synthetic but real: authenticated session, persistent project/mission registry, server receipts, JSONL audit, idempotency replay, revision conflict, server emergency stop and reload recovery. `.runtime/` is intentionally ignored. Provider operations, private registry import, live Sara/native device acceptance, Suno execution, OpenMontage execution and Milad Command dispatch are still manual-required or blocked and must not be presented as completed.

Next implementation priority is the remaining visual correction: make the existing central Sara stage and nine specialists the above-fold homepage composition, compact the RTL navigation, strengthen image/card depth without replacing approved identities, and rerun five-viewport day/night screenshots. Then continue authorized native-source integration without inventing missing source or spending paid credits.
