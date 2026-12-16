# MILAD UNIFIED V7 — Approved visual implementation system

## Authority and mode

This is a preserve-and-extend implementation of the existing V6 portal. The original cinematic homepage, animated sky, meteor field, Sara portrait and nine specialist media assets are protected. The approved visual references are used as layout and material direction; they do not replace real repository assets.

## Design read

- Artifact: two-page RTL portal — cinematic landing (`#/`) and operational dashboard (`#/dashboard`).
- Audience: Milad as owner/operator; high information density without losing hierarchy.
- Visual language: cinematic command center, dimensional smoked glass, illuminated controls, Persian-first labels with restrained English system tags.
- Mode: redesign-preserve / additive extension.
- Visual variance: 6/10.
- Motion intensity: 5/10 desktop, 2/10 mobile and reduced-motion.
- Information density: 8/10 dashboard, 3/10 landing.
- Asset dependence: 10/10; use existing Sara, specialist and video assets.
- Brand fidelity: 10/10.

## Tokens

Primary surfaces are deep navy/ink (`#050b14`, `#081522`, `#0c1b2a`) with blue (`#60a5fa`), emerald (`#34d399`) and gold (`#e8b867`) as semantic accents. Purple is reserved for one secondary module state and never used as the dominant gradient. Typography remains Vazirmatn for Persian UI and Orbitron for compact numeric/system labels.

Spacing follows a 4px base with 8/12/16/24/32px rhythm. Dashboard panels use 14–22px radii, 1px low-alpha edges, layered shadows and a restrained inner highlight. Controls have hover, focus-visible, active and disabled states. Motion uses short ease-out transitions and pauses under `.reduced` or `prefers-reduced-motion`.

## Page contracts

`#/` is the cinematic landing page and keeps the existing stage. Its primary CTA opens `#/dashboard`. `#/dashboard` is the operational dashboard with clock, Persian calendar, Quick Capture, charts, registry summaries and module access. Internal pages expose Back and Dashboard actions; dashboard exposes Home.

## Truthfulness boundaries

Music artwork, audio URLs, approval state and completion evidence are rendered only when present in the registry. Manual progress and verified production completion are separate fields. No Suno/provider call is made by this implementation.
