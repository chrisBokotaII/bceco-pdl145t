# Offline / synchronization qualification — BCECO / PDL-145T

**Date:** 2026-11-29  
**Verdict for code path:** **QUALIFIED FOR PILOT / PRODUCTION CODE GATES**  
**Live production field matrix:** **NOT VERIFIED** (requires devices on production after cutover)

---

## Architecture under test

- IndexedDB queue (`offlineStorage`) for reports and photos  
- `runFullOfflineSynchronization` — photos first, then idempotent report submit (`clientSubmissionId`)  
- Outcomes: `SYNCED` | `CONFLICT_SERVER` | `CONFLICT_LOCAL` | `FAILED`  
- Explicit server conflict → queue retained; **never** counted as synchronized  

---

## Automated evidence

| Scenario | Status | Evidence |
| --- | --- | --- |
| Assignment lost mid-queue → 409-style; queue preserved | **PASS** | `src/services/offline/__tests__/reassignmentConflict.test.ts` |
| Idempotent replay does not duplicate | **PASS** | Same suite |
| Staging: reassign then sync → HTTP **409** `conflictDetected=true` | **PASS** | `npm run test:staging-e2e` 2026-11-29T20:22Z |
| Staging: private photo upload then submit | **PASS** | Same E2E |
| Server strips `dataUrl` on persist (no silent Blob bypass) | **PASS** | `stripEmbeddedPhotoDataUrls` + unit |

Command: `npm run test:offline` (included in `npm test`).

---

## Field matrix (operator / pilot devices)

Run on staging first; repeat on production only after Blob + env isolation PASS.

| # | Scenario | Expected | Staging | Production |
| --- | --- | --- | --- | --- |
| 1 | Create report offline | Draft in IndexedDB | _manual_ | _pending_ |
| 2 | Reload draft offline | Data intact | _manual_ | _pending_ |
| 3 | Capture photos offline | Queued locally | _manual_ | _pending_ |
| 4 | Reconnect + sync | Photos then report; status SYNCHRONISE | E2E partial | _pending_ |
| 5 | Interrupt sync mid-flight | Queue durable; retry safe | unit/idempotent | _pending_ |
| 6 | Retry after network failure | No silent discard | code path | _pending_ |
| 7 | Double-submit same operation | Idempotent / no duplicate row | unit + server | _pending_ |
| 8 | Timeout after successful write | Replay idempotent | design | _pending_ |
| 9 | Reassignment with unsynced data | CONFLICT_SERVER; local recoverable | E2E + unit | _pending_ |
| 10 | Concurrent updates | Version / conflict handling | staging validate lock | _pending_ |

---

## Non-negotiables

- Failed sync must not delete local field data.  
- `CONFLICT_SERVER` must not increment “synced” counters.  
- Rejected photos remain in local queue / draft until resolved.  

---

## Limitations

- No multi-device chaos test recorded in CI.  
- In-memory rate limits and Neon cold starts can delay sync under free compute — operational, not silent data loss.  
