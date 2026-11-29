import { get, put } from '@vercel/blob';
import { isProduction } from './env.ts';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_BYTES = Math.floor(4.5 * 1024 * 1024);

export type DetectedImageKind = 'jpeg' | 'png' | 'webp';

/** Validate image bytes by magic header (do not trust extension / declared MIME alone). */
export function detectImageKind(buffer: Buffer): DetectedImageKind | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function mimeForKind(kind: DetectedImageKind): string {
  if (kind === 'png') return 'image/png';
  if (kind === 'webp') return 'image/webp';
  return 'image/jpeg';
}

/**
 * Strip JPEG APP1 (EXIF/XMP) and APP0/COM comment segments.
 * Field GPS must live in report JSON fields — never rely on embedded EXIF.
 * PNG/WebP returned unchanged (no EXIF APP1 equivalent in our pipeline).
 */
export function stripJpegExif(buffer: Buffer): Buffer {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return buffer;
  const out: number[] = [0xff, 0xd8];
  let i = 2;
  while (i < buffer.length - 1) {
    if (buffer[i] !== 0xff) {
      // Entropy-coded scan — copy remainder
      for (let j = i; j < buffer.length; j++) out.push(buffer[j]);
      break;
    }
    // Skip fill bytes
    while (i < buffer.length && buffer[i] === 0xff) i++;
    if (i >= buffer.length) break;
    const marker = buffer[i];
    i++;
    // Standalone markers without length
    if (marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(0xff, marker);
      continue;
    }
    if (i + 1 >= buffer.length) break;
    const segLen = (buffer[i] << 8) | buffer[i + 1];
    if (segLen < 2 || i + segLen > buffer.length) break;
    // Drop APP0–APP15 (0xE0–0xEF) and COM (0xFE) — removes EXIF GPS/thumbnails
    const drop = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!drop) {
      out.push(0xff, marker);
      for (let j = 0; j < segLen; j++) out.push(buffer[i + j]);
    }
    i += segLen;
    // SOS (start of scan) — copy rest including compressed data
    if (marker === 0xda) {
      for (let j = i; j < buffer.length; j++) out.push(buffer[j]);
      break;
    }
  }
  return Buffer.from(out);
}

export function isPrivateBlobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

/**
 * Persists image bytes to Vercel Blob as **private** when a token is configured.
 * Local/dev without token returns the data URL (never written to Postgres by callers).
 */
export async function storeImageDataUrl(opts: {
  dataUrl: string;
  pathname: string;
  contentType?: string;
}): Promise<{
  /** Server-side locator (private blob URL or data URL). Do not expose to unauthorized clients. */
  storageUrl: string;
  pathname: string;
  sizeBytes: number;
  contentType: string;
  kind: DetectedImageKind;
  access: 'private' | 'local-data-url';
}> {
  const base64Idx = opts.dataUrl.indexOf('base64,');
  if (base64Idx < 0) {
    throw Object.assign(new Error('Encodage image base64 manquant.'), { status: 400 });
  }
  if (!opts.dataUrl.startsWith('data:image/')) {
    throw Object.assign(new Error('Type de média non autorisé.'), { status: 400 });
  }

  const declared = (opts.contentType || '').toLowerCase();
  if (declared && !ALLOWED_MIME.has(declared) && !declared.startsWith('image/')) {
    throw Object.assign(new Error('Type de fichier non autorisé.'), { status: 400 });
  }

  const buffer = Buffer.from(opts.dataUrl.slice(base64Idx + 7), 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_BYTES) {
    throw Object.assign(new Error('Taille image invalide (maximum ~4,5 Mo).'), { status: 400 });
  }

  const kind = detectImageKind(buffer);
  if (!kind) {
    throw Object.assign(new Error('Contenu image invalide (JPEG, PNG ou WebP requis).'), {
      status: 400,
    });
  }
  const contentType = mimeForKind(kind);
  const sanitized = kind === 'jpeg' ? stripJpegExif(buffer) : buffer;

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    if (isProduction()) {
      throw Object.assign(
        new Error('PRODUCTION_GUARD: BLOB_READ_WRITE_TOKEN requis (stockage privé uniquement).'),
        { status: 503 }
      );
    }
    const b64 = sanitized.toString('base64');
    return {
      storageUrl: `data:${contentType};base64,${b64}`,
      pathname: opts.pathname,
      sizeBytes: sanitized.byteLength,
      contentType,
      kind,
      access: 'local-data-url',
    };
  }

  const blob = await put(opts.pathname, sanitized, {
    access: 'private',
    contentType,
    token: process.env.BLOB_READ_WRITE_TOKEN,
    // Idempotent retry after Blob success + DB insert failure (same pathname).
    allowOverwrite: true,
  });
  return {
    storageUrl: blob.url,
    pathname: blob.pathname,
    sizeBytes: sanitized.byteLength,
    contentType,
    kind,
    access: 'private',
  };
}

/** Client-facing photo URL (authenticated API proxy — not a public Blob URL). */
export function clientPhotoProxyPath(photoId: string): string {
  return `/api/v1/photos/${encodeURIComponent(photoId)}/content`;
}

/** Stream a private blob for an authorized API response. */
export async function readPrivateBlob(storageUrlOrPath: string): Promise<{
  stream: ReadableStream;
  contentType: string;
} | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  if (storageUrlOrPath.startsWith('data:')) return null;
  let lastErr: unknown;
  for (let i = 0; i < 4; i++) {
    try {
      const result = await get(storageUrlOrPath, {
        access: 'private',
        token: process.env.BLOB_READ_WRITE_TOKEN,
      });
      if (!result?.stream) return null;
      return {
        stream: result.stream,
        contentType: result.blob.contentType || 'application/octet-stream',
      };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? `${err.message} ${String((err as any).cause ?? '')}` : String(err);
      if (!/ConnectTimeout|fetch failed|ECONNRESET|ETIMEDOUT|UND_ERR/i.test(msg) || i === 3) break;
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i));
    }
  }
  throw lastErr;
}
