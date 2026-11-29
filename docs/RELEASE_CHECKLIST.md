# Release-readiness checklist — BCECO / PDL-145T

**Date:** 2026-11-29 ~21:46 UTC (blocker-closure pass)  
**Deploy:** `dpl_gw4zDaMDP3cY99QtbBJnWmrYmXLt` / commit `a174df1`  
**Live health:** **200** `{"ok":true,"env":"production","store":"neon"}`  
**Verdict:** **READY FOR PRODUCTION — OPERATOR ACTIONS PENDING**

## Production gates

| # | Gate | Status | Evidence |
| --- | --- | --- | --- |
| P1 | Neon production ≠ staging | **PASS** | Branch ids distinct |
| P2 | `APP_ENV=production` | **PASS** | Env + health |
| P3 | Production Blob + token | **PASS** | `store_FonifzLym08Vv4BE` Production-only |
| P4 | Secret hygiene | **PASS** | Distinct `SESSION_SECRET`; `DEMO_SESSION_SECRET` / `STAGING_SEED_SECRET` off Production |
| P5 | Fail-closed boot (code) | **PASS** | Units + live boot with guards |
| P6 | Live `/api/health` | **PASS** | 200 production/neon |
| P7 | `/api/auth/me` unauth | **PASS** | **401** (not 404) |
| P8 | `/api/demo/*` blocked | **PASS** | **404** |
| P9 | Zero demo users | **PASS** | SQL |
| P10 | Blob security matrix | **NOT RUN** | Needs credentials |
| P11 | Coordinator smoke | **NOT RUN** | Needs credentials |
| P12 | Monitoring / RPO / staging rotate | **NOT VERIFIED** | Ops pending |

## Remaining operator actions

1. Supply coordinator credentials (or reset password out-of-band).  
2. Execute `PRODUCTION_BLOB_SECURITY_TEST.md`.  
3. Complete coordinator smoke (login/logout/dashboard/exports/audit).  
4. Approve RPO/RTO; configure monitoring alert test; rotate staging Blob token.

## Session note

Production `SESSION_SECRET` rotation **invalidates all prior sessions** — users must re-login.
