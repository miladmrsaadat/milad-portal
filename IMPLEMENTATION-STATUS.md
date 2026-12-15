# Unified Workspace V7 — implementation status

Date: 2026-12-15
Branch: `integration/manus-unified-v7`
Base: verified PR5 `4c4632112537fc7cab6ba226d13890e7559cf47d`

## Quality-gate status

The shared backend has passed the critical backend quality gate using synthetic data only. The implementation now fails closed when authentication is not explicitly configured, does not expose an owner session to unauthenticated callers, applies route scopes server-side, serializes all mutations through a write mutex, validates revisions and idempotency keys, validates project references and attachment metadata, and persists an integrity-checked envelope with an atomic write and backup recovery path.

The synthetic session is available only when `NODE_ENV=development`, `MILAD_V7_MODE=synthetic`, `MILAD_SYNTHETIC_TOKEN` is explicitly supplied, and the caller presents the documented proof header and purpose. There is no hardcoded fallback token. Outside explicit development mode, the synthetic session endpoint returns `503 auth_not_configured`; real mode requires an explicitly supplied `MILAD_AUTH_TOKEN` and never creates an owner session.

Persistent storage is `.runtime/v7-db.json` with SHA-256 envelope validation, atomic replacement, mode `0600`, and `.bak` recovery. If both primary and backup are unreadable, health and mutations return `503 storage_corrupt`; the server does not silently initialize an empty registry. The server exposes OpenAPI 3.0.3 at `/api/v1/openapi.json`, now version `2.0.0`, including security schemes, request schemas, headers and error responses.

## Verified existing functionality

The V6 shell, approved Sara and nine specialist assets, legacy routes, registry route, localStorage state, V7 routes, Mission Builder, server receipts and existing commits remain preserved. External providers, private imports, production deployment, merge and paid generation remain disabled.

Run a synthetic local candidate with:

```bash
NODE_ENV=development MILAD_V7_MODE=synthetic MILAD_SYNTHETIC_TOKEN='set-a-test-only-random-token' PORT=4173 node server/index.js
```

For real operation, do not use synthetic mode; provide the deployment's authenticated token through its secret manager as `MILAD_AUTH_TOKEN`. No real private data or provider credentials were used in this gate.
