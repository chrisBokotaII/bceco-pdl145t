# Production deployment runbook — BCECO / PDL-145T

Controlled cutover only. No destructive automated tests against live production.

---

## Session invalidation note (2026-11-29)

Production `SESSION_SECRET` was rotated and isolated from Preview/Development. **All existing Bearer sessions are invalid.** Users must re-authenticate after deploy `dpl_gw4zDaMDP3cY99QtbBJnWmrYmXLt` (`a174df1`).

## 1. Pre-deployment checklist

- [x] Release branch green: `npm run lint`, `npm test`, `npm run build:api` (pre-push 2026-11-29)
- [x] Neon **production** branch identified (`br-tiny-brook-bbno1lan`) — distinct from `staging`
- [ ] Neon snapshot / restore branch available (history retention 6h on Build plan; operator confirms RPO)
- [x] Production private Blob store provisioned; token set on Vercel **Production** only (`store_FonifzLym08Vv4BE`)
- [x] Env isolation verified (names/targets — never paste values):

| Name | Production | Staging / Preview |
| --- | --- | --- |
| `APP_ENV` | `production` | `staging` |
| `DATABASE_URL` | production pooler | staging pooler |
| `SESSION_SECRET` | production-only | staging-only |
| `BLOB_READ_WRITE_TOKEN` | production store | staging store |
| `STAGING_SEED_SECRET` | **unset** | set |
| `DEMO_SESSION_SECRET` | **unset** | optional (memory demo) |
| `VITE_API_MODE` | `postgres` | `postgres` |

- [ ] No `@pd145t.test` users planned for production
- [ ] Coordinator one-time provisioning plan ready (below)
- [ ] On-call / escalation contacts named

---

## 2. Secure one-time coordinator provisioning

### 2a. Create coordinator (only if none exists)

1. On an operator machine with production `DATABASE_URL` only in a local shell (not committed):
   ```bash
   APP_ENV=production npm run db:seed:prod-admin
   ```
2. This script creates a user only when the email does **not** already exist. It will **not** reset an existing password.
3. Confirm the admin email is **not** `@pd145t.test` and `is_demo_data` is false.

### 2b. Initialize / reset password for existing Production coordinator

Target (verified live): `USR-PROD-COORD-001` / `coordonnateur@bceco.cd` / `COORDINATEUR` / active / non-demo.

1. Operator machine with **Production** `DATABASE_URL` whose host contains `ep-weathered-moon-bbfpz0qa` (never staging).
2. Apply migration `0001_must_change_password` on Production **before** reset (separate approval).
3. Deploy app build that enforces the first-login password gate (separate approval).
4. Interactive reset (CSPRNG temporary password shown **once** on operator TTY — never in Chat, argv, env, or git):
   ```bash
   APP_ENV=production ALLOW_PRODUCTION_COORD_PASSWORD_RESET=I_UNDERSTAND npm run db:reset:prod-coord-password
   ```
5. Confirm the on-screen account summary and type the confirmation phrase. Script sets `must_change_password=true` and revokes sessions.
6. Remit the temporary password to the coordinator **out-of-band**. Do not paste it into Cursor Chat.
7. Coordinator logs in → forced password-change screen → new password → new session → dashboard.
8. Create agents only with explicit ≥10-character passwords; communicate out-of-band.
9. Clear the terminal scrollback after copying the temporary password.

---

## 3. Migration procedure

1. **Verify backup** — Neon snapshot or fork of production into an isolated restore branch; confirm row counts.
2. **Apply reviewed migrations**  
   ```bash
   APP_ENV=production DATABASE_URL_UNPOOLED=<production-direct> npm run db:migrate
   ```
3. **Verify schema + journal** — tables present; `drizzle` journal matches applied SQL. Never `db:push` when `APP_ENV=production`.
4. **Smoke** — `/api/health`, login, bootstrap, one read-only coordinator list.
5. **Monitor** — error rate, latency, Neon connection failures for the agreed window.
6. **Abort** — if smoke fails: stop traffic, restore DB from snapshot on an isolated branch first, validate, then promote per recovery section. Do not `TRUNCATE` production ad hoc.

---

## 4. Deployment sequence

1. Freeze non-essential writes if migrating schema (short window).
2. Apply migrations (section 3) if any pending.
3. Deploy application to Vercel Production (Git promote or `vercel deploy --prod` by operator).
4. Confirm Production env includes Blob token and excludes staging/demo secrets.
5. Hit `/api/health` → `env: "production"`, `store: "neon"`.
6. Run post-deploy smoke (section 5).
7. Open monitoring window (minimum 60 minutes for first cutover).

---

## 5. Post-deployment smoke tests

| # | Check | Pass |
| --- | --- | --- |
| 1 | `/api/health` production/neon | |
| 2 | Coordinator login | |
| 3 | Agent login (scoped projects) | |
| 4 | Draft save + offline queue still present after reload | |
| 5 | Photo upload private + signed view | |
| 6 | Report submit; coordinator validate | |
| 7 | Export Excel/CSV/PDF (small filter) | |
| 8 | Agent denied export (**403**) | |
| 9 | `/api/staging/seed` → **403/404** | |
| 10 | `/api/demo/*` → **404** | |
| 11 | Demo email login → generic failure | |

---

## 6. Rollback triggers

- Auth outage or mass 5xx after deploy  
- Data corruption / wrong Neon branch  
- Blob uploads failing or public exposure  
- Migration verification failure  

### Application rollback

1. Vercel → Deployments → promote previous known-good Production deployment.  
2. Re-run smoke section 5.  
3. Keep migrations as-is unless DB rollback is required (do not auto-rollback schema).

### Database recovery

1. Fork/restore to **isolated** branch from snapshot.  
2. Validate app against that branch URL.  
3. Only then promote / swap connection strings with dual operator approval.  
4. Never restore by wiping the live production branch in place without a validated clone.

### Blob recovery

Follow `BACKUP_AND_ENV.md` Blob procedure. Database restore does **not** restore object bytes. Re-`put` missing private objects to exact pathnames using the **production** token only.

---

## 7. Compromised credentials

| Asset | Action |
| --- | --- |
| User account | Coordinator deactivates user; user changes password (revokes sessions) |
| `SESSION_SECRET` | Rotate Production secret; redeploy; all sessions invalid |
| `BLOB_READ_WRITE_TOKEN` | Rotate store token; update Production env; redeploy |
| Neon role password | Rotate in Neon console; update `DATABASE_URL*` |

---

## 8. Responsible operators

| Role | Name / contact | Duties |
| --- | --- | --- |
| Deploy lead | _operator fill_ | Cutover, rollback decision |
| DB owner | _operator fill_ | Neon migrate / restore |
| Security | _operator fill_ | Secret rotation, incident |
| On-call | _operator fill_ | Alerts first response |
