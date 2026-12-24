/**
 * Compress an oversized image in the browser until it fits the byte limit.
 * The original file is returned unchanged when it already fits or cannot be
 * decoded, so the caller always enforces the final size check.
 */
export async function compressImageToLimit(
  file: File,
  maxBytes: number,
): Promise<File> {
  if (file.size <= maxBytes) return file;
  if (!file.type.startsWith("image/")) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }

  try {
    const maxSides = [2560, 2048, 1600, 1280, 1024, 800, 640];
    const qualities = [0.86, 0.76, 0.66, 0.55, 0.45];
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    const longestSide = Math.max(bitmap.width, bitmap.height);

    for (const maxSide of maxSides) {
      const scale = Math.min(1, maxSide / longestSide);
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) break;
      // JPEG has no alpha channel; paint white so transparent PNGs stay clean.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);

      for (const quality of qualities) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality),
        );
        if (!blob) continue;
        if (blob.size <= maxBytes) {
          return new File([blob], `${baseName}.jpg`, {
            type: "image/jpeg",
            lastModified: file.lastModified,
          });
        }
      }
    }
    return file;
  } finally {
    bitmap.close();
  }
}
