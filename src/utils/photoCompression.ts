export interface CompressedImageResult {
  dataUrl: string;
  sizeKb: number;
  width: number;
  height: number;
}

/**
 * Downscales and compresses an existing HTMLCanvasElement into a compact JPEG data URL.
 */
export function compressCanvasToPhoto(
  sourceCanvas: HTMLCanvasElement,
  maxDimension = 1024,
  quality = 0.72
): CompressedImageResult {
  let targetW = sourceCanvas.width;
  let targetH = sourceCanvas.height;

  if (targetW > maxDimension || targetH > maxDimension) {
    if (targetW >= targetH) {
      targetH = Math.round((targetH / targetW) * maxDimension);
      targetW = maxDimension;
    } else {
      targetW = Math.round((targetW / targetH) * maxDimension);
      targetH = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, targetW);
  canvas.height = Math.max(1, targetH);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas for image compression.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64Bytes = Math.round((dataUrl.length * 3) / 4);
  const sizeKb = Math.max(1, Math.round(base64Bytes / 1024));

  return {
    dataUrl,
    sizeKb,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Compresses and downscales a field photo client-side so photos stored offline
 * inside localStorage remain fast and lightweight (~50–120 KB per photo).
 */
export function compressImageFile(
  file: File,
  maxDimension = 1024,
  quality = 0.72
): Promise<CompressedImageResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = img.width;
        tempCanvas.height = img.height;
        const tctx = tempCanvas.getContext('2d');
        if (!tctx) {
          reject(new Error('Could not initialize image canvas.'));
          return;
        }
        tctx.drawImage(img, 0, 0);
        try {
          resolve(compressCanvasToPhoto(tempCanvas, maxDimension, quality));
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Compression failed.'));
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
