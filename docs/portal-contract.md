# Portal <-> MILAD COMMAND / TOOP / Agent Wall — shared contract v1

Version: portal-contract/1 (2027-01-01). Portal remains the primary source for projects.
Do not create a second Agent Wall inside the portal.

## Existing bridge (already in milad_command, tested locally)
- `POST /v1/snapshot` — versioned summary: projects, agent items, inbox, agent profiles
  (stable IDs, fa/en names, roles, relative portraits `assets/orbit/avatars/<id>-256.webp`),
  music/film route availability. Transient, manual refresh.
- `POST /v1/capture` — carries operationId, title, body, destination, kind, priority,
  optional agent/project IDs, dueAt, empty attachments. Inbox limit 1,000 chars incl.
  metadata; conflicts/stale state fail closed with 409. SHA-256 receipt index in portal.
- `POST /v1/poll` — portal-only, session code required (401/403/503 semantics).

## Shared fields (both sides must version any change here)
Agent ID · Project ID · Task ID · Task Status · Progress Source · Last Activity ·
Message ID · Output Links · Evidence · Connection Capabilities · Schema Version.

## Connection capabilities vocabulary
Not Configured · Configured · Authenticated · Tested · Operational · Degraded · Blocked ·
View Only · Manual · Unavailable. A stored key or MCP registration alone is NOT Operational.

## TOOP / Agent Wall
- TOOP repo `miladmrsaadat/Toop` is private; not readable without connector access (2027-01-01).
- Agent Wall is completed in a separate Manus mission. Portal only prepares this contract
  and links/adapters; no parallel Agent Wall UI is built in the portal.
- Any contract change increments the schema version and is noted in both repos.

## Roster mapping (unresolved, needs Milad approval)
Mission names: Milad, Barbod, KAMI, SARA, MANI, GP, MANOUCH, RAFIGH, HAKI, CODY, ANI, NAD.
Recovered code roster (portal agents.js = milad_command agents.json):
nexo, argus, shaho, webo, novak, viera, jergeh, pixel, reflex, radar
(+ external: grok, gemini, chatgpt, manus, claude).
No evidence maps the two lists; the portal shows both and labels the mission list unmapped.
