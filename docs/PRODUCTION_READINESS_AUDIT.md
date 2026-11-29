# Production readiness audit — BCECO / PDL-145T

**Audit date:** 2026-11-29  
**Re-verified:** 2026-11-29 ~21:10 UTC (final go-live verification)  
**Scope:** Repository code, automated tests, Vercel env *names/targets* (no secret values), Neon branch inventory, live Production HTTP probes, prior staging evidence.  
**Rule:** Staging PASS ≠ production PASS. Do not mark operator actions complete without live proof.

Statuses: `PASS` | `FAIL` | `NOT VERIFIED` | `NOT APPLICABLE`

---

## 1. Infrastructure isolation

| Requirement | Status | Evidence / required proof |
| --- | --- | --- |
| Separate Neon production vs staging branches | **PASS** | Neon project `wild-sky-27260807`: branches `production` (`br-tiny-brook-bbno1lan`, default/primary) and `staging` (`br-falling-poetry-bby050hq`). Restore drill branch `staging-restore-drill-2026-11-29` isolated. |
| Production Vercel `DATABASE_URL` ≠ staging | **PASS** (target scope) | Vercel project `prj_f8NZUYk2mAlLZMH6qqBWC1Ye6KKw`: `DATABASE_URL` exists for **production** target and separately for **preview+development**. Values not decrypted; operator must confirm hosts differ. |
| Production Blob store separate from staging | **FAIL** | Staging `BLOB_READ_WRITE_TOKEN` bound to store `store_vMlkq2Fy2jOcd6yo` on **preview+development only**. **No** Production `BLOB_READ_WRITE_TOKEN`. Code now fails closed without it (`assertProductionRuntimeGuards`). |
| No `STAGING_SEED_SECRET` on production | **PASS** (target scope) | Variable present on preview+development only. Runtime guard rejects boot if set under `APP_ENV=production`. |
| `APP_ENV=production` on Production | **PASS** | Plain env `APP_ENV=production` on production target; `staging` on preview/dev. |
| No demo seed path in production | **PASS** (code) | `allowsDemoSeed()` false; `/api/staging/seed` requires `isStagingLike()`; `/api/demo/*` returns 404 when `isProduction()`. |
| Reject `@pd145t.test` / `isDemoData` in production | **PASS** (code + units) | `auth.ts` login + bearer; agent create; photo token path. Units in `securityGates` / `productionGuards`. |
| Distinct production `SESSION_SECRET` | **FAIL** | Same Vercel env id `kdtz3CrTbioRUUD2` targets **production+preview+development** — not production-specific. |
| Remove `DEMO_SESSION_SECRET` from production | **FAIL** (config) | Still present on production+preview+development (re-checked 2026-11-29T21:08Z). |
| Secrets absent from client bundle | **PASS** | Prior `dist/` scan; rebuild 2026-11-29T21:09Z green. Only `VITE_API_MODE` is client-facing. |
| Production endpoints intended | **FAIL** (live) | `GET /api/health` and `/api/auth/me` → Express **404** on `bceco-pdl145t.vercel.app` (2026-11-29T21:10Z). Deploy `dpl_va2jnCTJaQ5ojaksyPUVxqfo839M` outdated vs local Neon API. |

### Production provisioning checklist (names only)

| Variable | Where | Production rule |
| --- | --- | --- |
| `APP_ENV` | Vercel → Production | Exact value `production` |
| `DATABASE_URL` | Vercel → Production | Neon **production** branch pooler only |
| `DATABASE_URL_UNPOOLED` | Operator migrate machine / CI secret | Neon production **direct** (migrations only) |
| `SESSION_SECRET` | Vercel → Production **only** | ≥32 chars; not shared with staging |
| `BLOB_READ_WRITE_TOKEN` | Vercel → Production **only** | Token for a **new** private production Blob store |
| `VITE_API_MODE` | Vercel → Production | `postgres` |
| `STAGING_SEED_SECRET` | — | **Must be unset** on Production |
| `DEMO_SESSION_SECRET` | — | **Must be unset** on Production |

---

## 2. Blob / photo security

| Requirement | Status | Evidence |
| --- | --- | --- |
| Private storage by default | **PASS** (code) + staging live | `blobStore` `access: 'private'`; staging E2E anonymous private host **403**. |
| Auth before content serve | **PASS** | Bearer or signed token; anon **401** (staging E2E + units). |
| Signed token bound to photo id | **PASS** | `photoAccess.test.ts`; staging foreign token **401**. |
| Expiry / integrity | **PASS** | Units + staging expired/invalid **401**. |
| Magic-byte validation + size limit | **PASS** | `securityGates` / `blobStore` (~4.5 MB, jpeg/png/webp). |
| JPEG EXIF strip | **PASS** | Unit test; PNG/WebP unchanged (documented residual). |
| No `dataUrl` persisted in report JSON | **PASS** (code fix 2026-11-29) | `stripEmbeddedPhotoDataUrls` on submit; unit coverage. |
| Production live Blob matrix | **FAIL** / blocked | Re-check 2026-11-29: no prod store; matrix **NOT RUN**. See `PRODUCTION_BLOB_SECURITY_TEST.md`. |
| Orphan cleanup procedure | **PASS** (docs + script) | `npm run db:cleanup-orphans`; `BACKUP_AND_ENV.md`. |

---

## 3. Database / migrations

| Requirement | Status | Evidence |
| --- | --- | --- |
| Migration journal integrity | **PASS** | `drizzle/0000_init.sql` + `drizzle/meta/_journal.json`. |
| `db:push` blocked in production | **PASS** | `package.json` script exits when `APP_ENV=production`. |
| Bounded DB retries | **PASS** | `withDbRetry` max 4; photo insert checks existing id. |
| Neon free-tier suspend | **NOT VERIFIED** / residual risk | Project default `suspend_timeout_seconds=0`; ConnectTimeout mitigated by warm/retry — paid compute still recommended. |
| Production restore drill | **NOT VERIFIED** | Staging restore PASS; `list_snapshots` → `[]` on 2026-11-29; production restore must use isolated fork. |
| RPO/RTO | **NOT VERIFIED** | Still requires operator approval (`BACKUP_AND_ENV.md`). |

---

## 4. Authentication & authorization

| Requirement | Status | Evidence |
| --- | --- | --- |
| Exactly two roles | **PASS** | `COORDINATEUR` / `AGENT_TERRAIN` only. |
| Password hashing (bcrypt) | **PASS** | `auth.ts`; hashed session tokens. |
| Generic auth errors | **PASS** | `Identifiants incorrects.` |
| Login rate limit | **PASS** (per isolate) | In-memory; residual: not distributed. |
| Timing-equalised login path | **PASS** (code fix) | Dummy bcrypt on missing user. |
| Password change revokes sessions | **PASS** (code fix) | `revokeAllSessionsForUser`. |
| Agent create requires explicit password | **PASS** (code + UI fix) | No default `ChangeMe2026!` / `Demo2026!`. |
| Reassign target must be active agent | **PASS** (code fix) | Role + `isActive` checks. |
| IDOR / forged-ID | **PASS** | `npm run test:idor` 8/8; full suite includes 23 prior forged scenarios historically; current suite **29/29**. |
| Export coordinator-only | **PASS** | Staging E2E agent **403**; forged-ID. |
| Bearer in localStorage | **NOT APPLICABLE** as cookie CSRF | Design uses Bearer; residual XSS risk documented — not cookie session. |
| `/api/demo/*` in production | **PASS** (code fix) | 404 middleware when `isProduction()`. |

---

## 5. Offline / sync

| Requirement | Status | Evidence |
| --- | --- | --- |
| Queue retained on conflict | **PASS** | `reassignmentConflict.test.ts`; staging 409. |
| `CONFLICT_SERVER` not counted synced | **PASS** | `syncEngine.ts` outcomes. |
| Idempotent replay | **PASS** | Unit + server `clientSubmissionId`. |
| Full field offline matrix on production | **NOT VERIFIED** | See `PRODUCTION_OFFLINE_SYNC_QUALIFICATION.md`. |

---

## 6. Exports

| Requirement | Status | Evidence |
| --- | --- | --- |
| Excel / CSV / PDF generation | **PASS** (staging + units) | Staging artifacts under `.staging-e2e-artifacts/`; `exportArtifacts.test.ts`. |
| CSV formula injection defence | **PASS** | `escapeCsvCell` + unit. |
| Production-equivalent large-set load | **NOT VERIFIED** | No controlled prod-scale load test recorded. |

---

## 7. Performance

| Requirement | Status | Evidence |
| --- | --- | --- |
| p50/p95/p99 under realistic load | **NOT VERIFIED** | Not invented; operator/staging load window required. |
| Recovery after Neon cold start | **PARTIAL** | Mitigations shipped; free-tier suspend remains. |

---

## 8. Monitoring & ops

| Requirement | Status | Evidence |
| --- | --- | --- |
| Request correlation id | **PASS** (code) | `X-Request-Id` middleware. |
| Security headers | **PASS** | Express + `vercel.json`. |
| Structured alerting / on-call | **NOT VERIFIED** | Requires operator Vercel/log drain + escalation contacts. |
| Incident / rollback docs | **PASS** (docs) | `PRODUCTION_DEPLOYMENT_RUNBOOK.md`. |

---

## 9. Automated quality gates (re-run 2026-11-29T21:09Z)

| Command | Result |
| --- | --- |
| `npm run lint` | PASS |
| `npm test` | **29/29 PASS** |
| `npm run build` / `build:api` | PASS |
| `npm run test:security` | PASS |
| `npm run test:idor` | PASS |
| `npm run test:staging-e2e` | Prior PASS (2026-11-29); **not** run against production |

## 10. Coordinator / smoke (live Production)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Real coordinator in Production DB | **PARTIAL** | 1 active `COORDINATEUR`, domain `@bceco.cd`, `is_demo_data=false` |
| Zero demo users | **PASS** | demo_emails=0, demo_flagged=0 |
| Coordinator login / dashboard / exports | **NOT VERIFIED** | Blocked by live `/api/auth` 404 |
| Agent create requires explicit password | **PASS** (code) | API + UI; live UI not exercised on Production |

## 11. Monitoring / recovery ops

| Requirement | Status | Evidence |
| --- | --- | --- |
| Structured logs / correlation | **PASS** (code) | Not proven on live Production function logs |
| Alerts configured and tested | **NOT VERIFIED** | `PRODUCTION_MONITORING.md` contacts still empty |
| Rollback documented | **PASS** (docs) | Executable only after a known-good Production deploy exists |
| Staging Blob rotated | **NOT VERIFIED** | Same staging store/token env id as prior audit |

---

## Highest-risk gaps closed in-repo (prior mission — still present in tree)

1. Strip embedded photo `dataUrl` on report persist.  
2. Revoke all sessions on password change.  
3. Require explicit agent passwords (API + UI).  
4. Fail closed: Blob token, no staging/demo secrets in production.  
5. Block `/api/demo/*` in production.  
6. Reassign only to active `AGENT_TERRAIN`.  
7. CSV formula-injection neutralisation.  
8. Request correlation IDs; photo `Cache-Control: private, no-store`.

## Remaining blockers (operator)

See `PRODUCTION_GO_LIVE_DECISION.md` (B0–B11). **Do not upgrade verdict until live health, Blob matrix, and secret isolation pass.**
