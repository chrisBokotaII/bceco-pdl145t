# Production monitoring & incident response — BCECO / PDL-145T

**Gate status (2026-11-29T22:08Z):** **NOT VERIFIED** — rules/docs alone do not pass this gate.

## What the application emits

| Signal | Mechanism |
| --- | --- |
| Request correlation | Response header `X-Request-Id` (client may send one) |
| Health | `GET /api/health` → `ok`, `env`, `store` |
| Auth failures | HTTP 401 generic message; audit `CONNEXION` on success |
| Authz failures | 403 on coordinator/export/photo paths |
| Server errors | `console.error` without passwords, tokens, signed URLs, or secrets |

**Never log:** passwords, Bearer tokens, signed photo query strings, `SESSION_SECRET`, Blob tokens, full report JSON with PII beyond audit summaries.

## Live configuration evidence (2026-11-29T22:08Z)

| Check | Result | Evidence |
| --- | --- | --- |
| Monitoring provider | **PARTIAL** | Vercel Runtime Logs (Hobby ~1h retention) + Neon Console metrics available by default |
| Log drains | **FAIL / empty** | `vercel drains ls` → **No drains** in team |
| Webhooks | **FAIL / empty** | `vercel webhooks ls` → **0 webhook(s)** |
| Alert conditions configured | **NOT VERIFIED** | No drain/webhook destination to attach 5xx / health / duration rules |
| Named operational contacts | **NOT VERIFIED** | Table below still empty |
| Test alert timestamp | **NOT RUN** | No destination |
| Confirmation of receipt | **NOT RUN** | — |
| Escalation procedure | **DOCUMENTED only** | Playbooks below; not exercised |

**Do not mark monitoring PASS merely because alert-rule text exists.**

## Required operator wiring

**Provider (proposed):** Vercel Runtime Logs + Log Drain (or agreed external sink) + Neon compute alerts.

- [ ] Vercel Log Drain / webhook to agreed sink  
- [ ] Alerts on 5xx rate, function duration, and health-check failures  
- [ ] Neon connection / compute alerts (suspension, storage)  
- [ ] Named recipients for alerts  
- [ ] Non-destructive alert test executed (date/time + recipient confirmation)

| Role | Contact | Escalation |
| --- | --- | --- |
| Primary on-call | _fill_ | Page within 15 min of critical alert |
| Deploy lead | _fill_ | Rollback authority |
| Security | _fill_ | Credential rotation |

Observable today without extra config: `/api/health`, `X-Request-Id`, Vercel function logs (short retention), Neon compute active time. **Alert destinations remain empty → gate pending.**

## Incident playbooks (pointers)

| Incident | First actions |
| --- | --- |
| Compromised account | Deactivate user; force password change; review audit logs |
| Compromised secret | Rotate per `PRODUCTION_DEPLOYMENT_RUNBOOK.md` §7; redeploy |
| DB corruption / bad migration | Freeze writes; restore on isolated branch; validate; promote |
| Missing photos | Blob recovery in `BACKUP_AND_ENV.md` |
| Bad deploy | Application rollback (previous Vercel deployment) |

## Sync / export / upload visibility

Monitor elevated rates of: photo upload 4xx/5xx, export 5xx, sync 409 storms, login 429. Correlation via `X-Request-Id` in client support tickets.
