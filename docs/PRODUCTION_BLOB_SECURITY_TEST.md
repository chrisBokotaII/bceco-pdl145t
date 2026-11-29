# Production Blob security verification

**Status:** PROCEDURE READY — **live evidence NOT RUN**  
**Verification date:** 2026-11-29 (~21:10 UTC)  
**Do not** substitute staging Blob results (`store_vMlkq2Fy2jOcd6yo` / `bceco-pdl145t-staging-blob`) for this document.

---

## Precondition check (this pass)

| Check | Result | Evidence |
| --- | --- | --- |
| Separate production Blob store exists | **FAIL** | Vercel storage: only `bceco-pdl145t-staging-blob` (`store_vMlkq2Fy2jOcd6yo`, `access=private`) found for the project |
| Production `BLOB_READ_WRITE_TOKEN` set | **FAIL** | Env listing: token present on **preview+development only**; **absent** on Production |
| Staging/Preview do not use production Blob credentials | **PASS** (no prod token yet) | Staging token comment: “Staging/private Blob store only — do not use on production” |
| Production API ready for upload/signed tests | **FAIL** | Live `/api/health` and `/api/auth/me` → **404** Express JSON on `bceco-pdl145t.vercel.app` |

---

## Live test matrix (run against production URL after store + redeploy)

Record HTTP status only; never paste tokens, signed URLs, or secret pathnames.

| # | Step | Expected | Result | Timestamp (UTC) |
| --- | --- | --- | --- | --- |
| 1 | Authenticated agent upload field photo | **201**, private; client URL `/api/v1/photos/...` only | **NOT RUN** | — |
| 2 | Anonymous `GET` photo content | **401** | **NOT RUN** | — |
| 3 | Authorized signed `GET .../content?t=…` | **200**, `Cache-Control: private, no-store` | **NOT RUN** | — |
| 4 | Malformed / altered token | **401** | **NOT RUN** | — |
| 5 | Expired token | **401** | **NOT RUN** | — |
| 6 | Token for photo A on photo B | **401** | **NOT RUN** | — |
| 7 | Anonymous GET raw private Blob host URL | **401** or **403** | **NOT RUN** | — |
| 8 | Unauthorized account retrieves another agent’s photo | **403** / **401** | **NOT RUN** | — |
| 9 | Oversized / non-image upload | **400** | **NOT RUN** | — |

---

## Pass criteria

All rows 1–9 match Expected.

| Field | Value |
| --- | --- |
| Operator | — |
| Production URL | `https://bceco-pdl145t.vercel.app` |
| Blob store id | **none provisioned** |
| Evidence artifact path | — |
| Overall | **NOT RUN — BLOCKED** |

---

## Staging reference (not production proof)

Staging live matrix PASS 2026-11-29T20:22:52Z–20:23:27Z — `STAGING_RELEASE.md` / `RELEASE_CHECKLIST.md`. Template only.
