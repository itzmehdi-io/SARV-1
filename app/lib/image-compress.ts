const HEIC_EXTENSION = /\.(heic|heif)$/i;
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;

/** HEIC/HEIF photos from iPhones and some Android cameras. */
export function isHeicImage(file: File): boolean {
  const type = file.type.toLowerCase();
  return (
    type === "image/heic" ||
    type === "image/heif" ||
    type === "image/heic-sequence" ||
    type === "image/heif-sequence" ||
    HEIC_EXTENSION.test(file.name)
  );
}

export function isImageFile(file: File): boolean {
  return file.type.toLowerCase().startsWith("image/") || IMAGE_EXTENSION.test(file.name);
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

/**
 * Decode an image with whichever browser decoder understands it. HEIC often
 * fails `createImageBitmap` (even on browsers that can show it in an <img>),
 * so fall back to a real image element and its native decoder.
 */
async function decodeImage(file: File): Promise<DecodedImage | null> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          release: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall through to the <img> decoder (important for HEIC on iOS Safari).
    }
  }
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("image decode failed"));
      image.src = url;
    });
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("empty image");
    }
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

/**
 * Compress an oversized image (or convert a HEIC/HEIF image to JPEG) in the
 * browser. When the image cannot be decoded the original file is returned
 * unchanged, so the caller still enforces the final size check and small HEIC
 * files can still be sent as-is on browsers without a decoder.
 */
export async function compressImageToLimit(
  file: File,
  maxBytes: number,
): Promise<File> {
  const heic = isHeicImage(file);
  if (!isImageFile(file)) return file;
  // Small standard images need no work; HEIC is always transcoded when
  // possible so every recipient's browser can open it.
  if (!heic && file.size <= maxBytes) return file;

  const decoded = await decodeImage(file);
  if (!decoded) return file;

  try {
    const maxSides = [2560, 2048, 1600, 1280, 1024, 800, 640];
    const qualities = [0.86, 0.76, 0.66, 0.55, 0.45];
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    const longestSide = Math.max(decoded.width, decoded.height);
    const jpegFile = (blob: Blob) =>
      new File([blob], `${baseName}.jpg`, {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });

    let smallest: Blob | null = null;
    for (const maxSide of maxSides) {
      const scale = Math.min(1, maxSide / longestSide);
      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) break;
      // JPEG has no alpha channel; paint white so transparent PNGs stay clean.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(decoded.source, 0, 0, width, height);

      for (const quality of qualities) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality),
        );
        if (!blob) continue;
        if (blob.size <= maxBytes) return jpegFile(blob);
        if (!smallest || blob.size < smallest.size) smallest = blob;
      }
    }
    // For HEIC keep the smallest JPEG (so a convertable photo isn't discarded
    // just because it is still over the cap) and let the caller report size.
    if (heic && smallest) return jpegFile(smallest);
    return file;
  } finally {
    decoded.release();
  }
}
