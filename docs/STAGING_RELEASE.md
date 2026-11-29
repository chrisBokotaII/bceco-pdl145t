# Staging release instructions (BCECO / PDL-145T)

## Prerequisites

- Neon branch **staging** with schema applied (`npm run db:migrate` using staging `DATABASE_URL_UNPOOLED`)
- Staging seed completed (`npm run db:seed:staging`) or `POST /api/staging/seed` with `x-staging-seed-secret`
- Vercel **Preview** / **Development** env group only:
  - `APP_ENV=staging`
  - `DATABASE_URL` = staging pooler
  - `SESSION_SECRET` = staging-only secret
  - `STAGING_SEED_SECRET` = staging-only
  - `BLOB_READ_WRITE_TOKEN` = **staging Blob store** `bceco-pdl145t-staging-blob` (never production store)
  - `VITE_API_MODE=postgres`
- Confirm Production env does **not** reuse staging `DATABASE_URL` or Blob token

## Neon stability notes (ConnectTimeout root cause)

| Finding | Detail |
| --- | --- |
| Root cause | Staging compute endpoint `ep-ancient-shape-bbuw0lyu` uses free-tier **`suspend_timeout_seconds=0`** (idle → suspend immediately). Mid-suite `ConnectTimeoutError` / `fetch failed` occurs when Neon or private Blob HTTPS is cold. |
| Account limit | Raising suspend timeout returned HTTP 412 (*modifying the suspend interval is not permitted on this account*). |
| Mitigations shipped | `warmDb()` + `withDbRetry()` (bounded, exponential backoff, max 4) on bootstrap/photo/export paths; 90s Neon fetch abort budget; E2E warms DB before photo/export; Blob `get` retries on connect timeout. |
| Ops tip | Before E2E / pilot demos: wake compute (`start_postgres_endpoint` / first query). Prefer paid Neon compute for sustained pilot traffic. |

Exports retry **read** and archive **insert** safely: each export uses a new `RPT-GEN` id (no overwrite of prior archives). Photo insert retries check existing `photoId` first (no duplicate rows).

## Deploy

1. Push the release branch to GitHub (Preview deploy auto).
2. In Vercel → Project → Deployments → open Preview URL.
3. Confirm `/api/health` returns `{ store: "neon", env: "staging" }`.

## Automated staging E2E (local against Neon staging)

```bash
# Uses .env.local (APP_ENV=staging + DATABASE_URL → staging branch + BLOB_READ_WRITE_TOKEN)
npm run test:staging-e2e
```

Script: `scripts/staging-e2e.mts` — coordinator + 2 agents, private photo upload, submit, validate, reassign, **HTTP 409** conflict, Agent B visibility, Excel/CSV/PDF artifacts, agent export 403, signed photo token matrix, anonymous private Blob **403**.

### Gate 2 execution log (2026-11-29) — PASS

| Step | Status |
| --- | --- |
| Health staging/neon | PASS |
| DB baseline (≥3 users/projects) | PASS (4 users / 24 projects) |
| Coord / Agent A / Agent B login | PASS |
| ACTIVE assignment selected | PASS (`DEMO-002` / `AFF-DEMO-002`) |
| Photo upload private Blob | PASS (201, `access=private`) |
| Submit report | PASS (201) |
| Coordinator validate | PASS (200) |
| Reassign A→B | PASS (200) |
| Post-reassign sync conflict | PASS (**409**, `conflictDetected=true`) |
| Agent B sees project | PASS |
| Excel / CSV / PDF export + artifacts | PASS (158286 / 16341 / 319064 bytes under `.staging-e2e-artifacts/`) |
| Agent export denied | PASS (403) |
| Photo anon / signed / invalid / expired / foreign | PASS (401 / 200 / 401 / 401 / 401) |
| Direct private Blob URL anonymous | PASS (**403**) |
| Overall Gate 2 | **PASS** (confirming uninterrupted green run 20:22:20Z–20:23:27Z UTC; prior green 20:19:30Z–20:20:09Z) |

## Manual checklist (seeded demo users — staging only)

| Role | Email | Password |
| --- | --- | --- |
| Coordinator | `coordinateur.demo@pd145t.test` | `Demo2026!` |
| Agent 1 | `agent1.demo@pd145t.test` | `Demo2026!` |
| Agent 2 | `agent2.demo@pd145t.test` | `Demo2026!` |

1. Coordinator login → bootstrap shows multiple projects/assignments.
2. Agent 1 login → only assigned projects visible.
3. Agent 1 offline → draft report + photo → queue.
4. Coordinator reassigns one of Agent 1’s projects to Agent 2.
5. Agent 1 online → sync → expect conflict (queue retained).
6. Agent 2 sees new assignment.
7. Coordinator validates a clean submission.
8. Coordinator export Excel/CSV/PDF.
9. Confirm photo URLs are `/api/v1/photos/.../content?t=...` (not raw public Blob).

## Forged-ID tests

```bash
npm run test:idor
# or full suite:
npm test
```

**Gate 4:** PASS (included in 23/23 automated tests, 2026-11-29).

## Production cutover (separate)

- Empty production DB (already migrated) + `db:seed:prod-admin` only
- `APP_ENV=production`, no `STAGING_SEED_SECRET`, no demo emails
- **Separate** production private Blob store + token
- Do not promote until release checklist is PASS for production gates / no CRITICAL blockers
