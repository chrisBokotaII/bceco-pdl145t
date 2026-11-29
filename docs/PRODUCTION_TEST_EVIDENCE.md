# Production qualification — test evidence

**Compiled / re-verified:** 2026-11-29 ~21:10 UTC  
**Rule:** Staging evidence is not production proof. No secret values recorded.

---

## Automated gates (this verification pass)

| Date/time (UTC) | Environment | Command | Result | Notes |
| --- | --- | --- | --- | --- |
| 2026-11-29T21:09Z | local | `npm run lint` | **PASS** | `tsc --noEmit` |
| 2026-11-29T21:09Z | local | `npm test` | **29/29 PASS** | security, IDOR, guards, offline, export |
| 2026-11-29T21:09Z | local | `npm run build:api` | **PASS** | `api/index.js` ~335 KB |
| 2026-11-29T21:09Z | local | `npm run build` | **PASS** | Vite + PWA (chunk size warning only) |
| 2026-11-29T21:09Z | local | `npm run test:security` | **PASS** | 9 tests |
| 2026-11-29T21:09Z | local | `npm run test:idor` | **PASS** | 8 tests |
| 2026-11-29T21:11Z | local | Fail-closed guard matrix | **PASS** | missing Blob / DEMO_SESSION / STAGING_SEED → FAIL; complete set → PASS |

---

## Production configuration probes (no secret values)

| Date/time (UTC) | Check | Result | Evidence |
| --- | --- | --- | --- |
| 2026-11-29T21:08Z | Vercel env targets | **PARTIAL** | `APP_ENV=production` on Production ✓; `STAGING_SEED_SECRET` absent on Production ✓; `DEMO_SESSION_SECRET` **present** on Production ✗; `SESSION_SECRET` **shared** prod+preview+dev ✗; `BLOB_READ_WRITE_TOKEN` **absent** on Production ✗; separate Production vs preview `DATABASE_URL` env ids ✓ |
| 2026-11-29T21:08Z | Blob stores | **FAIL** | Only `bceco-pdl145t-staging-blob` / `store_vMlkq2Fy2jOcd6yo` (`access=private`) |
| 2026-11-29T21:08Z | Neon production users | **PASS** (DB state) | total=1; demo_emails=0; demo_flagged=0; active_coordinators=1 (`@bceco.cd`); active_agents=0 |
| 2026-11-29T21:09Z | Neon production data volume | empty operational tables | projects/assignments/reports/photos/audit_logs/sessions = 0 |
| 2026-11-29T21:09Z | Neon snapshots | **NOT VERIFIED** | `list_snapshots` → `[]` |
| 2026-11-29T21:09Z | Neon production compute | residual risk | `suspend_timeout_seconds=0`; endpoint `ep-weathered-moon-bbfpz0qa` |
| 2026-11-29T21:08Z | Latest Production deploy | outdated | `dpl_va2jnCTJaQ5ojaksyPUVxqfo839M` (READY); predates current hardening commit set |

---

## Live Production HTTP probes

| Date/time (UTC) | URL / action | Result | Independent? |
| --- | --- | --- | --- |
| 2026-11-29T21:10Z | `GET /api/health` (Vercel-aware fetch) | **404** `{"error":"Point de terminaison API introuvable."}` Express | Yes |
| 2026-11-29T21:11Z | `GET /api/auth/me` | **404** same Express error | Yes |
| 2026-11-29T21:10Z | `GET /api/demo/auth/me` | **401** | Yes |
| 2026-11-29T21:10Z | `POST /api/staging/seed` empty body | **404** | Yes |
| 2026-11-29T21:10Z | `GET /` | **200** HTML shell | Yes |

**SSO note:** Project has `ssoProtection.deploymentType=all_except_custom_domains`. Anonymous probes may hit auth HTML on some aliases; API JSON results above used Vercel-aware fetch where noted.

---

## Production smoke / Blob matrix / coordinator login

| Gate | Result | Limitation |
| --- | --- | --- |
| Coordinator interactive login | **NOT VERIFIED** | Production `/api/auth/*` 404; credentials not used/printed |
| Assign / draft / submit / validate / exports / audit | **NOT RUN** | Blocked by API surface |
| Production Blob matrix | **NOT RUN** | Store not provisioned — see `PRODUCTION_BLOB_SECURITY_TEST.md` |
| Monitoring alert test | **NOT VERIFIED** | Contacts still `_fill_` in `PRODUCTION_MONITORING.md` |
| RPO/RTO approval | **NOT VERIFIED** | Still “REQUIRES OPERATOR APPROVAL” |
| Staging Blob token rotation | **NOT VERIFIED** | Same staging store/token env id as prior audit |

---

## Prior staging (not production proof)

| Gate | Result |
| --- | --- |
| `npm run test:staging-e2e` (2026-11-29) | PASS — artifacts under `.staging-e2e-artifacts/` |
| Staging private Blob deny + signed matrix | PASS |

---

## Known limitations

- Production deployment is not the current local hardened build.  
- Fail-closed boot with current code + current Production env would reject missing Blob and forbidden `DEMO_SESSION_SECRET`.  
- No invented performance metrics.  
