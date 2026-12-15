# Next-agent handoff

Resume from the latest commit on `integration/manus-unified-v7`. G0 and earlier V7 work remain preserved. Do not restart the portal or expand feature modules before reviewing the backend quality-gate result.

The backend is `server/index.js`. It serves `v6/` and `/api/v1/*` from one origin. Synthetic auth is intentionally fail-closed: use `NODE_ENV=development MILAD_V7_MODE=synthetic MILAD_SYNTHETIC_TOKEN=<random-test-token>` for tests only. The session request must include `X-Milad-Synthetic: 1` and `{"purpose":"automated-test"}`. Outside that exact mode, no synthetic session is issued. Real mode requires an explicit `MILAD_AUTH_TOKEN`; it does not issue owner credentials.

Storage uses an integrity envelope, atomic writes, a backup, and recovery/fail-closed behavior. `.runtime/` is ignored. Mutations require a valid `Idempotency-Key`, integer `expectedRevision`, authorization scope and pass through a write mutex. Project references, IDs, attachment metadata and list fields are validated server-side. OpenAPI is available at `/api/v1/openapi.json`.

Run the complete gate with:

```bash
node server/test-quality-gate.js
```

Do not claim production readiness merely from this synthetic gate. Remaining risks include deployment-level secret management, TLS/reverse-proxy policy, multi-process or multi-host locking if the service is horizontally scaled, real identity-provider integration, encrypted private file storage, and provider/native integration tests. No providers, private records, deployment or main merge were activated.
