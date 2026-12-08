# Backup, restore, and environment separation

## Environment separation

| Concern | Staging | Production |
| --- | --- | --- |
| Neon branch | `staging` | `production` |
| Vercel target | Preview / Development | Production |
| `APP_ENV` | `staging` | `production` |
| `DATABASE_URL` | Staging pooler | Production pooler |
| Demo `@pd145t.test` | Allowed + seedable | Rejected at login |
| `STAGING_SEED_SECRET` | Required for `POST /api/staging/seed` | Must be unset / unused |
| Blob token | Staging private store `bceco-pdl145t-staging-blob` (preview/dev only) | **Separate** production private store |

Client may only use `VITE_API_MODE` (`postgres` \| `memory`). Never put `DATABASE_URL`, `SESSION_SECRET`, `BLOB_READ_WRITE_TOKEN`, or seed secrets in `VITE_*` variables.

## Migrations (production-safe)

1. Author SQL under `drizzle/000N_name.sql` and append to `drizzle/meta/_journal.json`.
2. Review the SQL (no `DROP` / `TRUNCATE` of live data without an explicit, reviewed ops ticket).
3. Apply with:

```bash
APP_ENV=production DATABASE_URL_UNPOOLED=... npm run db:migrate
```

4. Do **not** run `npm run db:push` against production (`drizzle-kit push --force` can drift schema unsafely).

Staging may be reseeded via `npm run db:seed:staging` or `POST /api/staging/seed` with `x-staging-seed-secret`.

## Neon backup and restore

1. **Point-in-time / snapshots:** Neon Console → Project → Branches → history / snapshots.
2. **Branch restore:** Create a new branch from a snapshot or parent branch; validate app login + bootstrap against that branch URL before promoting.
3. **Logical dump (ops):** `pg_dump` via the **direct** (non-pooler) connection string when an offline file copy is required; store encrypted off-platform.
4. **Recovery drill:** At least once before cutover, restore staging from a snapshot/branch fork and verify counts + login.

### Gate 5 drill evidence (2026-11-29) — PASS

| Item | Value |
| --- | --- |
| Method | Neon branch fork (parent = `staging`) |
| Branch name | `staging-restore-drill-2026-11-29` |
| Branch id | `br-spring-violet-bbgewvnj` |
| Created | 2026-11-29T19:11:41Z |
| Parent | `staging` (`br-falling-poetry-bby050hq`) |
| Verified tables | `users`, `projects`, `assignments`, `field_reports`, `photos`, `audit_logs`, `sessions`, `sync_logs`, `generated_reports` |
| Counts at verify | users=4, projects=24, assignments=22, reports=34, photos=0 (pre–Blob E2E) |
| Notes | Live staging later accrued E2E audit/report/photo rows; restore branch remains a valid PITR copy. **No production branches touched.** |
| Blob limitation | Neon fork does **not** copy Vercel Blob objects. |

## Blob backup and recovery (exact procedure)

Photos store **metadata + `blob_url`** in Postgres. Image bytes live in Vercel Blob (private) when `BLOB_READ_WRITE_TOKEN` is set.

### What a Neon restore does / does not cover

| Restored | Not restored |
| --- | --- |
| `photos` rows (`id`, `project_id`, `agent_id`, `blob_url`, mime, size, …) | Actual Blob object bytes |
| Report/project links | Ability to stream missing objects |

### Recovery procedure (staging or production store — never cross environments)

1. **Freeze writes** on the affected environment (maintenance window).
2. **Restore Postgres** to the target Neon branch/snapshot (isolated restore branch first).
3. **Inventory referenced objects:**

```sql
SELECT id, blob_url, project_id, report_id, uploaded_at
FROM photos
WHERE blob_url LIKE 'https://%.blob.vercel-storage.com/%'
ORDER BY uploaded_at DESC;
```

4. **Detect missing Blob objects** (ops script / dashboard): for each `blob_url`, attempt authenticated `get(url, { access: 'private', token })`. Record HTTP failures as **missing**.
5. **Restore Blob bytes** from the last Blob backup (Vercel Blob has no Neon-style branch fork):
   - Prefer prior ops export of critical pathnames (`field-photos/**`, `avatars/**`) using the **same environment’s** token.
   - Re-`put` each missing object to the **exact pathname** with `access: 'private'` so `blob_url` rows remain valid.
6. **Re-verify** signed proxy: `GET /api/v1/photos/:id/content?t=…` returns 200 for authorized users; anonymous direct Blob URL remains **403**.
7. **Do not** point production `BLOB_READ_WRITE_TOKEN` at the staging store, and do not rewrite staging URLs to production hosts during recovery.

### Recommended ongoing Blob backup

- Weekly: list + download private objects for the environment store to encrypted off-platform storage (pathname-preserving).
- After large field campaigns: incremental backup of new `field-photos/**` pathnames.
- Document store id (staging: `store_vMlkq2Fy2jOcd6yo`) in ops runbooks — never commit tokens.

### Orphan photo cleanup

Photos store metadata + `blob_url` only (no image bytes in Postgres). Safe cleanup:

1. List `photos` where `report_id` is null and `uploaded_at` older than 7 days.
2. Delete Blob objects by URL when `BLOB_READ_WRITE_TOKEN` is set.
3. Delete the DB rows in the same ops window.

Prefer a staging dry-run first. Do not cascade-delete photos attached to submitted/validated reports.

## Photo / avatar hardening (2026-11-29)

- JPEG EXIF (APP0–APP15 / COM) stripped on upload (`stripJpegExif`); GPS for field reports remains in report JSON fields.
- API responses never return raw private Blob URLs for avatars or field photos (signed proxy / account avatar route).
- Live staging proof (2026-11-29T20:20:09Z): anonymous GET on private Blob host → **403**; authorized signed proxy → **200**.
- Report submit strips embedded `dataUrl` from `receptions.photos` before Postgres persist (Blob + signed proxy only).

## Production migration procedure (summary)

1. Verify Neon snapshot / isolated restore branch.  
2. `APP_ENV=production DATABASE_URL_UNPOOLED=… npm run db:migrate`  
3. Verify schema + journal.  
4. Smoke tests (`PRODUCTION_DEPLOYMENT_RUNBOOK.md`).  
5. Monitor errors/latency.  
6. Abort per runbook; restore on isolated branch first — never auto-reset/seed production.

## RPO / RTO targets (require operator approval)

Formal signature worksheet: `PRODUCTION_RPO_RTO_APPROVAL.md` (**unsigned** as of 2026-11-29T22:08Z).

| Objective | Proposed target | Current capability check | Status |
| --- | --- | --- | --- |
| **Database RPO** | **1 hour** | Neon `history_retention_seconds=21600` (**6h**) on Build — **does not meet 1h** without plan/retention change | **REQUIRES OPERATOR APPROVAL** |
| **Application RTO** | **4 hours** | Staging restore drill PASS; Production drill not run | **REQUIRES OPERATOR APPROVAL** |
| **Photo RPO** | **24 hours** | Depends on off-platform Blob backup; none receipted for Production | **REQUIRES OPERATOR APPROVAL** |
| **Photo recovery RTO** | **8 hours** | Procedure documented; timed Production drill not run | **REQUIRES OPERATOR APPROVAL** |

### Neon “empty snapshots” clarification (2026-11-29)

`list_snapshots` returning `[]` does **not** mean backups are disabled. On the current **Build** plan, recovery is via **history retention** (PITR / branch restore within `history_retention_seconds`), not necessarily named snapshot objects. Executable recovery: create an isolated restore branch from history in Neon Console, validate, then promote. Manual snapshot creation remains recommended before risky migrations.

A database backup alone does **not** restore photo bytes. Production Blob store id: `store_FonifzLym08Vv4BE` (private).
