# Next-agent handoff

Resume from the latest commit on `integration/manus-unified-v7`; do not restart from main or PR4. PR5 is already stacked on PR4. The historical G0 bundle is preserved only as local ref `integration/claude-unified-v7-recovered`; the original G1 SHA was unavailable, so commit `06797ac` is the truthful recovery commit.

The current implementation is a static dependency-free V6 application extended with V7 surfaces in `v6/index.html`, `v6/assets/css/portal.css` and `v6/assets/js/app.js`. Existing IDs, assets and localStorage must be preserved. Start the preview with `python3 -m http.server 4173 --bind 127.0.0.1` from `v6/`.

Next priority: extract shared contracts into a real authenticated backend without duplicating the registry or queue; then replace local-only receipts with server receipts, idempotency and authorization tests. Keep external provider operations manual/blocked until explicitly authorized. Re-run five viewport checks after every layout change and retain the exact ten identity assets.
