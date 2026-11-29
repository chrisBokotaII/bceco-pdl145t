# Release-readiness checklist — BCECO / PDL-145T

**Date:** 2026-11-29 (final production go-live verification, ~21:10 UTC)  
**Automated:** `npm test` **29/29 PASS**; `npm run lint` PASS; `npm run build` / `build:api` PASS; `npm run test:security` PASS; `npm run test:idor` PASS  
**Live Production probes:** `/api/health` **404**; Blob store **not provisioned**; secrets isolation **incomplete**  
**Verdict:** **READY FOR PRODUCTION — OPERATOR ACTIONS PENDING**  
**Detail:** `PRODUCTION_GO_LIVE_DECISION.md` · Audit: `PRODUCTION_READINESS_AUDIT.md` · Evidence: `PRODUCTION_TEST_EVIDENCE.md`

Statuses: `PASS` | `FAIL` | `BLOCKED` | `NOT TESTED` | `PARTIAL` | `NOT VERIFIED`

## Pilot / staging gates (retained)

| # | Gate | Status | Evidence / notes |
| --- | --- | --- | --- |
| 1 | Staging env isolation | **PASS** | Neon `staging` + Vercel preview/dev; Blob preview+dev only |
| 2 | Staging E2E | **PASS** | 2026-11-29T20:22Z artifacts |
| 3 | Photo security (staging live) | **PASS** | Private upload; anon/signed/direct Blob matrix |
| 4 | Forged-ID authorization | **PASS** | `npm run test:idor` 2026-11-29T21:09Z |
| 5 | Backup / restore drill (staging) | **PASS** | Restore branch; Blob recovery documented |
| 6–10 | Locks / rate limit / seed gate / db:push / export authz | **PASS** | Prior + unit evidence |

## Production gates (verified this pass)

| # | Gate | Status | Evidence / notes |
| --- | --- | --- | --- |
| P1 | Neon production branch separate | **PASS** | `production` (`br-tiny-brook-bbno1lan`) ≠ `staging` |
| P2 | Production `APP_ENV=production` | **PASS** | Vercel Production target |
| P3 | Production Blob store + token | **FAIL** | No prod store; no Production `BLOB_READ_WRITE_TOKEN` |
| P4 | Production secret hygiene | **FAIL** | `DEMO_SESSION_SECRET` on Production; `SESSION_SECRET` shared across targets; `STAGING_SEED_SECRET` absent ✓ |
| P5 | Fail-closed production boot (code) | **PASS** | Local guard matrix 2026-11-29T21:11Z |
| P6 | Live Production boot / health | **FAIL** | `/api/health` → 404 Express; deploy outdated |
| P7 | Zero demo users in Production DB | **PASS** | SQL: demo_emails=0, demo_flagged=0 |
| P8 | Real coordinator provisioned in DB | **PARTIAL** | 1 active `COORDINATEUR` `@bceco.cd`; **login not verified** |
| P9 | Production Blob security matrix | **BLOCKED** | `PRODUCTION_BLOB_SECURITY_TEST.md` NOT RUN |
| P10 | Production functional smoke | **BLOCKED** | Auth/API surface not healthy |
| P11 | Monitoring / RPO-RTO / Blob rotate | **NOT VERIFIED** | Contacts empty; snapshots `[]`; rotation unproven |
| P12 | Cutover runbook documented | **PASS** | `PRODUCTION_DEPLOYMENT_RUNBOOK.md` |

## Required environment variables (names only)

| Variable | Staging | Production |
| --- | --- | --- |
| `APP_ENV` | `staging` | `production` |
| `DATABASE_URL` | Staging pooler | Production pooler |
| `DATABASE_URL_UNPOOLED` | Staging direct | Production direct |
| `SESSION_SECRET` | Staging-only | Production-only (≥32) |
| `STAGING_SEED_SECRET` | Set | **Unset** |
| `DEMO_SESSION_SECRET` | Optional | **Unset** |
| `BLOB_READ_WRITE_TOKEN` | Staging store | **Separate** production store |
| `VITE_API_MODE` | `postgres` | `postgres` |

## Operator blockers (exact)

1. Fix Production env (Blob token; remove `DEMO_SESSION_SECRET`; isolate `SESSION_SECRET`).  
2. Redeploy current hardened build → prove `/api/health` production/neon.  
3. Run Blob matrix + coordinator login + non-destructive smoke.  
4. Backup/monitoring/RPO approval + staging Blob rotation proof.

## Verdict rationale

Code and automated gates remain green; Neon DB isolation and demo absence look sound. **Live Production configuration and API cutover are not complete.** Therefore: **READY FOR PRODUCTION — OPERATOR ACTIONS PENDING**.
