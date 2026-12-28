import type { ReceiptInput } from "./registrations";
import {
  ALLOWED_RECEIPT_TYPES,
  MAX_RECEIPT_BYTES,
} from "~/shared/constants";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Detect an image type from its magic bytes instead of trusting the client. */
export function sniffImageType(bytes: Uint8Array): string | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return "image/webp";
  }
  return null;
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export type ReceiptParseResult =
  | { ok: true; data: ReceiptInput }
  | { ok: false; error: string };

export async function parseReceiptFile(
  file: FormDataEntryValue | null,
): Promise<ReceiptParseResult> {
  if (!file || typeof file === "string" || file.size === 0) {
    return { ok: false, error: "تصویر رسید پرداخت را انتخاب کنید." };
  }
  if (!(ALLOWED_RECEIPT_TYPES as readonly string[]).includes(file.type)) {
    return {
      ok: false,
      error: "فقط تصویر JPG، PNG یا WebP قابل قبول است.",
    };
  }
  if (file.size > MAX_RECEIPT_BYTES) {
    return {
      ok: false,
      error: "حجم تصویر بیش از حد مجاز است. تصویر کوچک‌تری انتخاب کنید.",
    };
  }
  const buffer = new Uint8Array(await file.arrayBuffer());
  const mime = sniffImageType(buffer);
  if (!mime) {
    return {
      ok: false,
      error: "فایل انتخاب‌شده تصویر معتبر نیست. فقط JPG، PNG یا WebP بفرستید.",
    };
  }
  return {
    ok: true,
    data: {
      mime,
      size: buffer.byteLength,
      name: (file.name || "receipt").slice(0, 120),
      data: bytesToBase64(buffer),
    },
  };
}
