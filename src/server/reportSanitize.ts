import type { FieldReport } from '../types/domain.ts';

/** Never persist client-side base64 photo payloads in Postgres — Blob + signed proxy only. */
export function stripEmbeddedPhotoDataUrls(report: FieldReport): FieldReport {
  const photos = (report.receptions?.photos ?? []).map((p) => ({
    ...p,
    dataUrl: '',
  }));
  return {
    ...report,
    receptions: {
      ...report.receptions,
      photos,
    },
  };
}
