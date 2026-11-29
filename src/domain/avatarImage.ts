const MAX_EDGE = 384;
const JPEG_QUALITY = 0.82;
const MAX_OUTPUT_CHARS = 400_000;

/**
 * Reads an image File, downscales it, and returns a JPEG data URL suitable
 * for storing on the user profile (keeps demo/Firebase payloads small).
 */
export async function fileToProfileAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Seuls les fichiers image sont acceptés pour la photo de profil.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Image trop volumineuse (maximum 8 Mo avant compression).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Impossible de préparer la prévisualisation de l’image.');
      }
      ctx.drawImage(bitmap, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      if (dataUrl.length > MAX_OUTPUT_CHARS) {
        throw new Error('Photo encore trop lourde après compression. Choisissez une image plus légère.');
      }
      return dataUrl;
    } finally {
      bitmap.close();
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
