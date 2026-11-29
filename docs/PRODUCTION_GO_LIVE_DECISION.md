# Production go-live decision — BCECO / PDL-145T

**Decision date:** 2026-11-29 (final verification pass, ~21:10 UTC)  
**Verdict:** **READY FOR PRODUCTION — OPERATOR ACTIONS PENDING**

---

## Why not “READY FOR PRODUCTION”

Mandatory live operator evidence is **missing or failing**:

1. **No production Blob store / Production `BLOB_READ_WRITE_TOKEN`.** Only store found: `bceco-pdl145t-staging-blob` (`store_vMlkq2Fy2jOcd6yo`, `access=private`). Token env is **preview+development only**.
2. **`SESSION_SECRET` is not production-specific** — single Vercel env id targets production+preview+development.
3. **`DEMO_SESSION_SECRET` is still attached to Production** (must be unset before a guarded production boot).
4. **Live Production API smoke fails:** `GET https://bceco-pdl145t.vercel.app/api/health` → Express JSON **404** `Point de terminaison API introuvable.` (Vercel-aware fetch). `/api/auth/me` → **404**. `/api/demo/auth/me` → **401**. Latest Production deployment (`dpl_va2jnCTJaQ5ojaksyPUVxqfo839M`) predates current hardening and does not expose the Neon `/api/health` surface present in the local tree.
5. **Production Blob security matrix not executed** (`PRODUCTION_BLOB_SECURITY_TEST.md` still pending).
6. **Coordinator login / full smoke / exports / photo matrix on Production** — not verified (blocked by API surface + no authorized interactive credential use).
7. **Neon `list_snapshots` empty**; monitoring contacts/alerts unchecked; RPO/RTO not approved; staging Blob rotation not proven.

## Why not “NOT READY FOR PRODUCTION”

In-repository hardening and automated gates remain green. Neon **production** branch is separate; Production `APP_ENV=production` and Production `DATABASE_URL` target exist; Production DB has **zero** `@pd145t.test` / `is_demo_data` users and **one** active non-demo `COORDINATEUR` (`@bceco.cd`). Fail-closed guards are proven locally. Remaining gaps are **operator configuration, redeploy, and live provider verification** — not unfinished architecture work.

---

## Remaining blockers (verified 2026-11-29)

| ID | Owner | Missing action | Proof required |
| --- | --- | --- | --- |
| B0 | Operator | Deploy **current** hardened release to Production (after B1–B3) | Live `/api/health` → `{ok:true,env:"production",store:"neon"}` |
| B1 | Operator | Create private production Blob store; set Production-only `BLOB_READ_WRITE_TOKEN` | Store id ≠ `store_vMlkq2Fy2jOcd6yo`; env target = production only |
| B2 | Operator | Remove `DEMO_SESSION_SECRET` from Production target | Env listing: absent on production |
| B3 | Operator | Replace shared `SESSION_SECRET` with **production-only** secret (≥32) | Production target exclusive; staging uses different secret |
| B4 | Operator | Complete `PRODUCTION_BLOB_SECURITY_TEST.md` live matrix | All rows PASS with UTC timestamps |
| B5 | Operator | Confirm Production `DATABASE_URL` host = Neon production endpoint `ep-weathered-moon-bbfpz0qa` | Host/branch match (no secret paste) |
| B6 | Operator | Coordinator login + password change; create agent with explicit ≥10-char password | Smoke PASS; still 0 demo users |
| B7 | Operator | Non-destructive production smoke (dashboard, assign, draft, submit, validate, photo, exports, audit) | Checklist signed in evidence doc |
| B8 | Operator | Backup evidence (snapshot or approved PITR) + Blob recovery dry-run notes | Snapshot id or approved retention |
| B9 | Operator | Monitoring alerts tested; fill `PRODUCTION_MONITORING.md` contacts | Alert receipt |
| B10 | Operator | Approve RPO/RTO in `BACKUP_AND_ENV.md` | Explicit approval record |
| B11 | Operator | Rotate staging Blob token after shared-agent sessions | New token env id / rotation timestamp |

**Note:** Redeploying current code **before** B1–B3 will fail closed at boot (`BLOB_READ_WRITE_TOKEN` missing, `DEMO_SESSION_SECRET` forbidden). Fix Production env first, then deploy.

When **B0–B7** (and B4) complete with evidence and no new CRITICAL FAILs, upgrade to **READY FOR PRODUCTION**.

---

## Evidence index

| Document | Role |
| --- | --- |
| `PRODUCTION_READINESS_AUDIT.md` | Gate-by-gate audit (updated this pass) |
| `PRODUCTION_TEST_EVIDENCE.md` | Commands + live probes |
| `PRODUCTION_BLOB_SECURITY_TEST.md` | Live Blob procedure (still pending) |
| `PRODUCTION_DEPLOYMENT_RUNBOOK.md` | Cutover / rollback |
| `PRODUCTION_MONITORING.md` | Ops (contacts still empty) |
| `RELEASE_CHECKLIST.md` | Summary |
| `BACKUP_AND_ENV.md` | Backup / RPO/RTO |
