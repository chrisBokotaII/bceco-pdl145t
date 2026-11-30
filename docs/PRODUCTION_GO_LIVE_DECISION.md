# Production go-live decision — BCECO / PDL-145T

**Decision date:** 2026-11-29T22:08Z (operator gate-closure pass)  
**Deploy:** `dpl_J7N3rGdCxDnBX4Fw8zC78n2NpxNq` (docs) / API recovery `dpl_gw4zDaMDP3cY99QtbBJnWmrYmXLt` (`a174df1`)  
**Live health (re-probe):** **200** `{"ok":true,"env":"production","store":"neon"}`  
**Verdict:** **READY FOR PRODUCTION — OPERATOR ACTIONS PENDING**

---

## Why not “READY FOR PRODUCTION”

Mandatory live gates still open:

1. **Coordinator credential verification** — no out-of-band password available to this agent; login/logout/session/dashboard/authz **NOT RUN**.
2. **Production Blob security matrix** — store ready; matrix **NOT RUN** (credentials).
3. **Coordinator functional smoke** — **NOT RUN** (credentials).
4. **Monitoring alerts** — no drains, no webhooks, contacts empty; **no alert receipt**.
5. **RPO/RTO** — formal approval record prepared; **unsigned**. Proposed DB RPO 1h **not met** by current 6h Neon history.
6. **Staging Blob token cryptographic revoke** — env rebind + store scope updated; **same static token hash still valid** (CLI cannot mint/revoke store RW token; dashboard Revoke/Restore required).

## Why not “NOT READY FOR PRODUCTION”

Critical prior blockers remain closed with live evidence:

| Prior blocker | Status now |
| --- | --- |
| No production Blob store / token | **CLOSED** — `bceco-pdl145t-prod-private` (`store_FonifzLym08Vv4BE`, `access=private`), Production-only `BLOB_READ_WRITE_TOKEN` |
| Shared `SESSION_SECRET` | **CLOSED** — separate Production / Preview / Development secrets |
| `DEMO_SESSION_SECRET` on Production | **CLOSED** — Production target removed |
| Live `/api/health` Express 404 | **CLOSED** — **200** production/neon (re-verified 2026-11-29T22:08Z) |
| `/api/auth/me` Express 404 | **CLOSED** — unauthenticated **401** |
| `/api/demo/*` | **CLOSED** — **404** |
| Staging Blob store on Production env | **CLOSED** — staging store `store_vMlkq2Fy2jOcd6yo` → preview+development only; prod store Production-only |

---

## Remaining blockers

| ID | Owner | Action | Proof |
| --- | --- | --- | --- |
| B4 | Operator | Run full `PRODUCTION_BLOB_SECURITY_TEST.md` with coordinator/agent accounts | Matrix rows PASS |
| B6 | Operator | Coordinator login, logout, `/api/auth/me`, session invalidation, dashboard, authz, exports, audit | Checklist in evidence |
| B9 | Operator | Configure monitoring sink + named contacts + non-destructive alert test | Alert receipt timestamp |
| B10 | Decision-maker | Sign `PRODUCTION_RPO_RTO_APPROVAL.md` (adjust targets to match capability) | Named approval |
| B11 | Operator | Vercel Blob dashboard: Revoke + Restore RW token on staging store; update preview/dev; redeploy; prove old hash fails | New token hash ≠ old; old upload DENIED |

### Operator credential note (blocks B4/B6)

Production coordinator `USR-PROD-COORD-001` (`coo…@bceco.cd`) exists. This agent **does not** hold login secrets and will not invent, request, display, store, or log them. Provision credentials out-of-band via the secure login procedure, then re-run gates.

**Session invalidation:** Production `SESSION_SECRET` was rotated 2026-11-29. All prior Bearer sessions are invalid; every user must re-authenticate.

---

## Evidence index

| Document | Role |
| --- | --- |
| `PRODUCTION_READINESS_AUDIT.md` | Gates |
| `PRODUCTION_TEST_EVIDENCE.md` | Commands + live probes |
| `PRODUCTION_BLOB_SECURITY_TEST.md` | Blob matrix (pending run) |
| `PRODUCTION_MONITORING.md` | Alert wiring (pending) |
| `PRODUCTION_RPO_RTO_APPROVAL.md` | Formal RPO/RTO signature |
| `PRODUCTION_DEPLOYMENT_RUNBOOK.md` | Cutover / session note |
| `RELEASE_CHECKLIST.md` | Summary |
