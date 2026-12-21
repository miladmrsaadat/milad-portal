---
name: milad-visual-fidelity
description: Compare the private MILAD compositions with actual screens.
---

Read .codex/DESIGN-SYSTEM.md. Use release/local-ci.py visual pages to capture states. Match route, seed and size. Inspect edges, occlusion and density at each breakpoint. Recheck with the same capture and describe visible differences.

After a full capture run use python3 qa/v7/compare.py BASELINE CANDIDATE with Pillow installed. Review the moved bounds and changed fractions per screen. Set --max-changed only for a calibrated baseline. The metric includes live clock and video changes and does not assess design quality.
