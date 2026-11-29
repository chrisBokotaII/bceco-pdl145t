# Production go-live decision — BCECO / PDL-145T

**Decision date:** 2026-11-29 (blocker-closure pass, ~21:46 UTC)  
**Verdict:** **READY FOR PRODUCTION — OPERATOR ACTIONS PENDING**

---

## Why not “READY FOR PRODUCTION”

Mandatory live gates still open:

1. **Production Blob security matrix** — store provisioned, but matrix **NOT RUN** (requires coordinator credentials).
2. **Coordinator login + functional smoke** — credentials not available to this agent; not verified.
3. **Monitoring alerts** — contacts still empty; no alert test.
4. **RPO/RTO** — not explicitly approved by a decision-maker.
5. **Staging Blob token rotation** — not executed this pass.

## Why not “NOT READY FOR PRODUCTION”

Critical prior blockers were closed with live evidence:

| Prior blocker | Status now |
| --- | --- |
| No production Blob store / token | **CLOSED** — `bceco-pdl145t-prod-private` (`store_FonifzLym08Vv4BE`, `access=private`), Production-only `BLOB_READ_WRITE_TOKEN` |
| Shared `SESSION_SECRET` | **CLOSED** — separate Production / Preview / Development secrets |
| `DEMO_SESSION_SECRET` on Production | **CLOSED** — Production target removed |
| Live `/api/health` Express 404 | **CLOSED** — deploy `dpl_gw4zDaMDP3cY99QtbBJnWmrYmXLt` (`a174df1`) → **200** `{"ok":true,"env":"production","store":"neon"}` |
| `/api/auth/me` Express 404 | **CLOSED** — unauthenticated **401** (not 404) |

Root cause of API 404: Production was running the **outdated memory-demo** Express surface from `22bf9a9` (only `/api/demo/*`). Hardened Neon API was local-only until commit `a174df1` was pushed and deployed.

---

## Remaining blockers

| ID | Owner | Action | Proof |
| --- | --- | --- | --- |
| B4 | Operator | Run full `PRODUCTION_BLOB_SECURITY_TEST.md` with coordinator/agent accounts | Matrix rows PASS |
| B6 | Operator | Coordinator login, logout, dashboard, exports, audit smoke | Checklist in evidence |
| B9 | Operator | Configure monitoring contacts + non-destructive alert test | Alert receipt |
| B10 | Decision-maker | Approve RPO/RTO in `BACKUP_AND_ENV.md` | Named approval |
| B11 | Operator | Rotate staging Blob token; verify staging; revoke old | New env id + staging smoke |

### Operator credential note (blocks B4/B6)

Production coordinator `USR-PROD-COORD-001` (`coo…@bceco.cd`) exists. This agent **does not** hold `PROD_ADMIN_PASSWORD` / login secrets and will not invent them. Provide a one-time test password out-of-band (or reset via operator-controlled `seed`/DB) to complete Blob matrix and smoke.

**Session invalidation:** Production `SESSION_SECRET` was rotated 2026-11-29. All prior Bearer sessions are invalid; every user must re-authenticate after the deploy.

---

## Evidence index

| Document | Role |
| --- | --- |
| `PRODUCTION_READINESS_AUDIT.md` | Gates |
| `PRODUCTION_TEST_EVIDENCE.md` | Commands + live probes |
| `PRODUCTION_BLOB_SECURITY_TEST.md` | Blob matrix (pending run) |
| `PRODUCTION_DEPLOYMENT_RUNBOOK.md` | Cutover / session note |
| `RELEASE_CHECKLIST.md` | Summary |
