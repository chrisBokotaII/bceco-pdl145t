# Production Blob security verification

**Status:** STORE READY — **live matrix NOT RUN** (awaiting authorized accounts)  
**Verification date:** 2026-11-29T22:08Z (store/API still ready; matrix not executed)  

---

## Precondition check

| Check | Result | Evidence |
| --- | --- | --- |
| Separate production Blob store | **PASS** | `bceco-pdl145t-prod-private` / `store_FonifzLym08Vv4BE` |
| Store private | **PASS** | `access=private` |
| Production-only `BLOB_READ_WRITE_TOKEN` | **PASS** | Env target `production`; contentHint storeId=`store_FonifzLym08Vv4BE` |
| Staging/Preview use different store | **PASS** | Staging `store_vMlkq2Fy2jOcd6yo` on preview+development |
| Production API healthy | **PASS** | `/api/health` → 200 production/neon (`dpl_gw4zDaMDP3cY99QtbBJnWmrYmXLt`) |

---

## Live test matrix

| # | Step | Expected | Result | Timestamp (UTC) |
| --- | --- | --- | --- | --- |
| 1 | Authenticated upload | **201**, private; `/api/v1/photos/...` URL | **NOT RUN** | — |
| 2 | Anonymous content GET | **401** | **NOT RUN** | — |
| 3 | Authorized signed GET | **200**, `Cache-Control: private, no-store` | **NOT RUN** | — |
| 4 | Altered / invalid token | **401** | **NOT RUN** | — |
| 5 | Expired token | **401** | **NOT RUN** | — |
| 6 | Foreign photo token | **401** | **NOT RUN** | — |
| 7 | Direct private Blob URL anon | **401**/**403** | **NOT RUN** | — |
| 8 | Unauthorized user | **403**/**401** | **NOT RUN** | — |
| 9 | Bad/oversize upload | **400** | **NOT RUN** | — |

| Field | Value |
| --- | --- |
| Production URL | `https://bceco-pdl145t.vercel.app` |
| Blob store id | `store_FonifzLym08Vv4BE` |
| Overall | **NOT RUN — awaiting coordinator credentials** |

Do **not** use staging matrix results as production proof.
