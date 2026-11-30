# Production qualification — test evidence

**Last update:** 2026-11-29T22:08Z (operator gate-closure pass)  
**Rule:** No secret values. Staging ≠ production proof.

---

## Phase 1 — Production configuration (verified)

| Date/time (UTC) | Operation | Result | Evidence |
| --- | --- | --- | --- |
| 2026-11-29T21:33Z | Create private Blob store | **PASS** | `bceco-pdl145t-prod-private` / `store_FonifzLym08Vv4BE` / `access=private` / region `iad1` |
| 2026-11-29T21:42Z | Connect store → Production only + RW token | **PASS** | CLI `storage connect … --environment production --auth token --add-rw-token`; env contentHint storeId=`store_FonifzLym08Vv4BE`, target=`production` |
| 2026-11-29T21:40Z | Remove `DEMO_SESSION_SECRET` from Production | **PASS** | Env target now preview+development only |
| 2026-11-29T21:41–21:42Z | Isolate `SESSION_SECRET` | **PASS** | Distinct env ids: Production `Z597tZhd4imXq9QS`, Preview `yOwElyvxEGfAcavO`, Development `Z2xMJ5xjr5zepbVr` |
| 2026-11-29T21:43Z | `STAGING_SEED_SECRET` absent on Production | **PASS** | Env listing |
| 2026-11-29T21:43Z | `APP_ENV=production` | **PASS** | Env pull + health |
| 2026-11-29T21:43Z | Production `DATABASE_URL` host | **PASS** | `ep-weathered-moon-bbfpz0qa-pooler…` matches Neon production branch |
| — | Staging Blob remains preview/dev | **PASS** | `store_vMlkq2Fy2jOcd6yo` on preview+development only |

**Session invalidation:** Rotating Production `SESSION_SECRET` invalidates all existing sessions; users must log in again.

---

## Phase 2 — API recovery (verified)

| Date/time (UTC) | Finding / operation | Result |
| --- | --- | --- |
| Diagnosis | Root cause = **outdated deployment** serving memory-demo Express (no `/api/health`, only `/api/demo/*`). Not a rewrite bug; not missing route in current tree. | Confirmed |
| 2026-11-29T21:44Z | Commit `a174df1` pushed to `origin/main` | Deploy triggered |
| 2026-11-29T21:45Z | Production deploy `dpl_gw4zDaMDP3cY99QtbBJnWmrYmXLt` | **READY** |
| 2026-11-29T21:46Z | `GET /api/health` | **200** `{"ok":true,"env":"production","store":"neon"}` + `X-Request-Id` |
| 2026-11-29T21:46Z | `GET /api/auth/me` (no session) | **401** (not Express 404) |
| 2026-11-29T21:46Z | `GET /api/demo/auth/me` | **404** `{"error":"Not found."}` |
| 2026-11-29T21:46Z | `POST /api/auth/login` bad credentials | **401** |
| 2026-11-29T22:08Z | Re-probe `GET /api/health` | **200** `{"ok":true,"env":"production","store":"neon"}` |

Automated gates before push: `npm run lint` PASS; `npm test` 29/29 PASS; `npm run build:api` PASS.

---

## Phase 3 — Blob matrix

| Status | Notes |
| --- | --- |
| **NOT RUN** | Blocked on authorized coordinator/agent credentials. Store + Production API ready. See `PRODUCTION_BLOB_SECURITY_TEST.md`. |

---

## Phase 4 — Coordinator / smoke

| Status | Notes |
| --- | --- |
| **NOT RUN** | Coordinator `USR-PROD-COORD-001` present in DB; OOB credentials not available; login/logout/session/dashboard/authz not executed. Password not requested, displayed, stored, or logged. |

---

## Phase 5 — Ops

| Item | Result |
| --- | --- |
| Neon snapshots list | `[]` — **expected** on Build plan without manual snapshots (re-checked 2026-11-29T22:08Z) |
| Neon history retention | `history_retention_seconds=21600` (6h PITR window) — **provider evidence**, not empty “no backup” |
| Neon branches | `production` `br-tiny-brook-bbno1lan` ≠ `staging` `br-falling-poetry-bby050hq` (re-checked) |
| Monitoring contacts / alert test | **NOT VERIFIED** — `vercel drains ls` empty; `vercel webhooks ls` = 0; contacts blank |
| RPO/RTO approval | **NOT VERIFIED** — draft `PRODUCTION_RPO_RTO_APPROVAL.md` prepared; unsigned. Proposed DB RPO 1h **not** met by 6h history |
| Staging Blob rotation | **PARTIAL** — see Phase 5b |

### Phase 5b — Staging Blob token rotation (2026-11-29T22:00–22:08Z)

| Step | Result | Evidence (no secrets) |
| --- | --- | --- |
| Capture prior staging token fingerprint | **PASS** | SHA-256 prefix `3fa8181e3f84` (len=62); value not logged |
| `storage update … --add-rw-token` alone | **NO-OP for rotate** | Token hash unchanged; old upload still succeeded |
| Force env rebind via OIDC → token | **PASS (env)** | Removed then re-added `BLOB_READ_WRITE_TOKEN`; also `BLOB_STORE_ID`, `BLOB_WEBHOOK_PUBLIC_KEY` on preview+development |
| Staging store environments | **PASS** | `store_vMlkq2Fy2jOcd6yo` → **preview, development** only |
| Production store untouched | **PASS** | `store_FonifzLym08Vv4BE` → **production** only; static RW token |
| New token upload probe | **PASS** | Private `put` with current preview token succeeded; probe object cleaned up |
| Old token denied after rotate | **FAIL** | `same=true` hash `3fa8181e3f84`; old token upload **UNEXPECTED_SUCCESS** |
| Cryptographic revoke | **BLOCKED** | Vercel docs: revoke/restore RW token is **dashboard** action; CLI rebind does not mint a new store token |
| Staging app redeploy + signed photo E2E | **NOT COMPLETE** | No true new credential to validate; deferred until dashboard revoke/restore |

**Owner action for B11 close:** Blob store Settings → Revoke Token / Restore Read-Write Token on `bceco-pdl145t-staging-blob`; update preview+development env; redeploy preview; prove prior hash fails upload.

---

## Known limitations

- Vercel SSO protection may interfere with some anonymous probes; health verified via Vercel-aware fetch + PowerShell.
- Coordinator interactive flows require operator-supplied credentials.
