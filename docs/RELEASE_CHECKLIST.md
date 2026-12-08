# Release-readiness checklist — BCECO / PDL-145T

**Date:** 2026-11-29T22:08Z (operator gate-closure pass)  
**Deploy:** API recovery `dpl_gw4zDaMDP3cY99QtbBJnWmrYmXLt` / `a174df1`; latest Production `dpl_J7N3rGdCxDnBX4Fw8zC78n2NpxNq` / `a7fb5b1`  
**Live health:** **200** `{"ok":true,"env":"production","store":"neon"}` (re-verified 2026-11-29T22:08Z)  
**Verdict:** **READY FOR PRODUCTION — OPERATOR ACTIONS PENDING**

## Production gates

| # | Gate | Status | Evidence |
| --- | --- | --- | --- |
| P1 | Neon production ≠ staging | **PASS** | `br-tiny-brook-bbno1lan` ≠ `br-falling-poetry-bby050hq` |
| P2 | `APP_ENV=production` | **PASS** | Env + health |
| P3 | Production Blob + token | **PASS** | `store_FonifzLym08Vv4BE` Production-only |
| P4 | Secret hygiene | **PASS** | Distinct `SESSION_SECRET`; demo/staging secrets off Production |
| P5 | Fail-closed boot (code) | **PASS** | Units + live boot with guards |
| P6 | Live `/api/health` | **PASS** | 200 production/neon |
| P7 | `/api/auth/me` unauth | **PASS** | **401** (not 404) |
| P8 | `/api/demo/*` blocked | **PASS** | **404** |
| P9 | Zero demo users | **PASS** | SQL |
| P10 | Blob security matrix | **NOT RUN** | Needs credentials |
| P11 | Coordinator smoke | **NOT RUN** | Needs OOB credentials |
| P12a | Monitoring alert test | **NOT VERIFIED** | No drains/webhooks; contacts empty |
| P12b | RPO/RTO approval | **NOT VERIFIED** | Draft unsigned; 1h DB RPO unmet by 6h history |
| P12c | Staging Blob rotate+revoke | **PARTIAL** | Env rebound; token hash unchanged — dashboard revoke required |

## Remaining operator actions

1. Provision coordinator credentials out-of-band (do not share with logs/chat).  
2. Verify login, `/api/auth/me`, logout, session invalidation, dashboard, coordinator-only authz.  
3. Execute `PRODUCTION_BLOB_SECURITY_TEST.md` against Production store.  
4. Complete coordinator smoke (non-destructive).  
5. Configure monitoring sink + named contacts; run alert test; record receipt.  
6. Sign `PRODUCTION_RPO_RTO_APPROVAL.md` (adjust targets to match capability).  
7. Dashboard revoke/restore staging Blob RW token; redeploy preview; prove old token fails.

## Session note

Production `SESSION_SECRET` rotation **invalidates all prior sessions** — users must re-login.
