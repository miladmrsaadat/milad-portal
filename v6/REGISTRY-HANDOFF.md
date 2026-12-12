# Project registry handoff (v6)

Route: `#/registry` in the existing v6 application. It shares the existing `msp_v6_state_v1` store; no separate site, login, database or production deployment is introduced. Use the link on Home or Sara desk. The repository is public; do not commit real project records, private chat URLs, audio files, or credentials.

## Import contract

Use the private local file picker in the registry. A packet has `{"schemaVersion":"milad-registry/1","projects":[...]}`. Each record requires a stable ASCII `id`, `title`, `specialtyId`, `status`, ISO date `updatedAt`, and provenance (`source`, `sourceAgent`). Reuse the canonical IDs in the local state and across agent reports. `createdAt` may be null; do not manufacture a date. `progress` may be null; a numeric value requires `progressEvidence` and should describe measured milestone completion rather than design score. `status`: idea, active, review, blocked, done, archived. `specialtyId`: tech, automation, market, medical, cyber, uiux, music, graphic, content, ops. Optional fields: assigneeId (existing v6 AI IDs), priority, kind, parentId, notes, nextAction, aliases, superseded, links (HTTP/S), artifactLinks, latestAudio, coverUrl, versionCount, versions [{id,title,url,coverUrl,createdAt,model,note}], verified. Never provide private data in Git.

Repeated imports merge by stable ID, retain aliases/links/versions and existing screenshot; older evidence does not replace newer status. Exact same title with a different ID is refused for human reconciliation. This is not semantic deduplication: confirm work identity before grouping. Import validates type, timestamps, enum values, IDs, links and file size. Local thumbnails remain in existing IndexedDB, external covers load only on explicit click. Export includes registry records, not IndexedDB blobs. Keep full existing V6 backups separately.

## Agent workflow

1. Read the current canonical catalog (private export from owner). Review accessible history, repositories, artifacts, and recent tasks; state coverage gaps. Do not copy private content into this public repo.
2. Merge duplicate conversations/versions only when there is evidence of the same deliverable. Keep aliases, source links and version IDs, and suggest archiving rather than deleting conversations. Do not infer completion from a mockup, a build or a claim. Use timestamps and next actions.
3. Produce a private JSON packet matching this contract. For each music work set specialtyId=music, store one record and its versions; the existing music specialty uses the same canonical project data. Use the actual latest full song link, not an uploaded excerpt, and keep final approval separate. Label agent attribution evidence, not guesses.
4. Ask owner to import or submit via an authenticated future backend; do not auto-publish reports. Never touch parallel Codex branches, main, or existing design assets.
5. For code changes create a separate branch from a verified base, test, open a PR, do not merge without approval.

## QA before merge
- Existing homepage, agent specialty, task, Sara and deep-link routes still work.
- Registry route: search, agent and music filter, date sorting, unknown progress and sample exclusion; mobile and desktop no overflow.
- Invalid packet, unsafe URLs, duplicate IDs, title collisions, older update, repeated import, export/reimport; check storage failure rollback.
- Local uploaded thumbnail, external opt-in preview, song link; no unexpected network disclosure.
- Existing saved state remains unchanged until confirmed import.
- Real-browser and device QA required. Shared server sync/authentication and cross-agent direct writes are NOT implemented by this patch.
