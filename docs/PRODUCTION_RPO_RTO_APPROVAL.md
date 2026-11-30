# RPO / RTO formal approval — BCECO / PDL-145T

**Document status:** DRAFT — AWAITING BCECO OPERATOR SIGNATURE  
**Prepared:** 2026-11-29T22:05Z  
**Prepared by:** Production gate closure agent (evidence only; not an approver)

These targets are **proposals**, not guarantees. Approval does not create capability that the platform does not provide.

---

## Proposed targets (for review)

| Objective | Proposed target | Current provider capability (evidence) | Meets proposal? |
| --- | --- | --- | --- |
| Database RPO | **1 hour** | Neon project `wild-sky-27260807` `history_retention_seconds=21600` (**6 hours** PITR window on Build plan). Named snapshots list = `[]` (expected; recovery via history / branch fork). | **NO** — current PITR window is 6h, not ≤1h. Achieving 1h requires paid PITR upgrade or shorter retention product, then re-verify. |
| Application RTO | **4 hours** | Procedure: isolate restore branch → validate login/bootstrap → swap `DATABASE_URL` / promote → smoke. Staging restore drill **PASS** 2026-11-29 (`br-spring-violet-bbgewvnj`). Production restore drill **not executed**. | **CONDITIONAL** — procedure can meet 4h if staffed and Production drill succeeds; not proven on Production. |
| Photo RPO | **24 hours** | Vercel Blob has **no** Neon-style branch fork. Recovery depends on last off-platform Blob backup (procedure in `BACKUP_AND_ENV.md`). No weekly Blob backup receipt recorded for Production store `store_FonifzLym08Vv4BE`. | **NO evidence** that 24h photo RPO is currently met. |
| Photo recovery RTO | **8 hours** | Re-`put` missing private objects to exact pathnames using Production token only; then signed-proxy verify. Duration scales with object count and backup readiness. | **CONDITIONAL** — unmet without a verified off-platform Blob backup + timed drill. |

---

## Evidence references

| Item | Reference |
| --- | --- |
| Neon history retention | `history_retention_seconds=21600` on `wild-sky-27260807` (live Neon MCP 2026-11-29) |
| Staging restore drill | `BACKUP_AND_ENV.md` Gate 5 — PASS |
| Production Blob store | `store_FonifzLym08Vv4BE` / `bceco-pdl145t-prod-private` / private / Production-only |
| Blob recovery procedure | `BACKUP_AND_ENV.md` § Blob backup and recovery |
| Empty snapshots clarification | `BACKUP_AND_ENV.md` — empty list ≠ backups disabled |

---

## Operator decision (fill by authorized BCECO approver)

| Field | Value |
| --- | --- |
| Approver name | _pending_ |
| Role / authority | _pending_ |
| Date (UTC) | _pending_ |
| Database RPO approved | _[ ] 1h / [ ] other: ___ / [ ] reject_ |
| Application RTO approved | _[ ] 4h / [ ] other: ___ / [ ] reject_ |
| Photo RPO approved | _[ ] 24h / [ ] other: ___ / [ ] reject_ |
| Photo recovery RTO approved | _[ ] 8h / [ ] other: ___ / [ ] reject_ |
| Conditions / exceptions | _pending_ |
| Signature / attestation | _pending_ |

**Gate result until signed:** **NOT VERIFIED** — do not treat proposed numbers as approved production commitments.
