import { env } from "~/.server/env";
import {
  MAX_SUPPORT_ATTACHMENT_BYTES,
  MAX_SUPPORT_ATTACHMENTS,
} from "~/shared/constants";
import type { SupportAttachmentUpload } from "~/shared/types";
import { sniffImageType } from "./receipts";

export type PreparedSupportAttachment = {
  name: string;
  mime: string;
  size: number;
  data: string;
};

export type SupportAttachmentParseResult =
  | { ok: true; data: PreparedSupportAttachment }
  | { ok: false; error: string };

/**
 * Strip path separators, control characters and bidi overrides from a file
 * name. A name like `report<U+202E>fdp.exe` renders as `reportexe.pdf` in
 * most UIs — exactly the disguise a malicious attachment wants when an admin
 * downloads it. Also used on download, so rows stored before this check are
 * cleaned on the way out too.
 */
export function sanitizeSupportFileName(value: string): string {
  const cleaned = value
    .replace(/[\\/]+/g, "_")
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,
      "",
    )
    .trim()
    .slice(0, 180);
  return cleaned || "file";
}

/**
 * The only attachment types a ticket may carry: images, PDF and plain text.
 * The stored MIME always comes from sniffing the bytes, never from the
 * client's claim, so an executable renamed to `.png` is rejected and an HTML
 * file cannot be stored (and later served) as `text/html`.
 */
export const ALLOWED_SUPPORT_ATTACHMENT_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/bmp",
  "image/avif",
  "image/heic",
  "image/heif",
  "application/pdf",
  "text/plain",
] as const;

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/** ISO-BMFF brand (`ftyp` box) shared by AVIF/HEIC/HEIF phone photos. */
function sniffFtypImageType(bytes: Uint8Array): string | null {
  if (!asciiAt(bytes, 4, "ftyp")) return null;
  const brand = String.fromCharCode(...bytes.subarray(8, 12));
  if (brand === "avif" || brand === "avis") return "image/avif";
  if (["heic", "heix", "hevc", "hevx"].includes(brand)) return "image/heic";
  if (["mif1", "mif2", "msf1", "heif"].includes(brand)) return "image/heif";
  return null;
}

/**
 * Plain text means decodable UTF-8 with no control bytes besides tab/newline
 * (and an optional BOM). Markup (HTML/SVG/XML) is text-shaped but is exactly
 * what must not ride along, so a leading `<` after whitespace/BOM is refused.
 */
function isPlainText(bytes: Uint8Array): boolean {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return false;
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return false;
  }
  const head = text.replace(/^\ufeff/, "").trimStart();
  return !head.startsWith("<");
}

/** Sniffed allowlisted MIME for these bytes, or null when not allowed. */
export function sniffSupportAttachmentType(bytes: Uint8Array): string | null {
  const image = sniffImageType(bytes); // jpeg/png/webp, as for receipts
  if (image) return image;
  if (asciiAt(bytes, 0, "GIF87a") || asciiAt(bytes, 0, "GIF89a")) {
    return "image/gif";
  }
  // BMP: "BM" plus the little-endian file-size field matching the payload,
  // so a text file that merely starts with the letters BM stays text.
  if (
    asciiAt(bytes, 0, "BM") &&
    bytes.length >= 6 &&
    (bytes[2] | (bytes[3] << 8) | (bytes[4] << 16) | (bytes[5] << 24)) ===
      bytes.length
  ) {
    return "image/bmp";
  }
  const ftyp = sniffFtypImageType(bytes);
  if (ftyp) return ftyp;
  if (asciiAt(bytes, 0, "%PDF-")) return "application/pdf";
  if (isPlainText(bytes)) return "text/plain";
  return null;
}

export const SUPPORT_ATTACHMENT_TYPE_ERROR =
  "فقط تصویر، PDF یا فایل متنی قابل ارسال است.";

const MAX_BASE64_LENGTH = Math.ceil(MAX_SUPPORT_ATTACHMENT_BYTES / 3) * 4 + 64;

/**
 * Validate a base64 upload: 5 MB raw-byte limit plus the type allowlist
 * above, decided by the bytes themselves.
 */
export function parseSupportAttachment(
  input: SupportAttachmentUpload,
): SupportAttachmentParseResult {
  const name = sanitizeSupportFileName(input.name ?? "");
  const raw = (input.data ?? "").replace(/\s+/g, "");
  if (!raw) return { ok: false, error: "فایل معتبر نیست." };
  if (raw.length > MAX_BASE64_LENGTH) {
    return {
      ok: false,
      error: "حجم فایل نباید بیشتر از ۵ مگابایت باشد.",
    };
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) {
    return { ok: false, error: "فایل معتبر نیست." };
  }
  let bytes: Uint8Array;
  try {
    const binary = atob(raw);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
  } catch {
    return { ok: false, error: "فایل معتبر نیست." };
  }
  if (bytes.byteLength === 0) {
    return { ok: false, error: "فایل معتبر نیست." };
  }
  if (bytes.byteLength > MAX_SUPPORT_ATTACHMENT_BYTES) {
    return {
      ok: false,
      error: "حجم فایل نباید بیشتر از ۵ مگابایت باشد.",
    };
  }
  const mime = sniffSupportAttachmentType(bytes);
  if (!mime) {
    return { ok: false, error: SUPPORT_ATTACHMENT_TYPE_ERROR };
  }
  return {
    ok: true,
    data: { name, mime, size: bytes.byteLength, data: raw },
  };
}

export type PrepareSupportAttachmentsResult =
  | { ok: true; data: PreparedSupportAttachment[] }
  | { ok: false; error: string };

export function prepareSupportAttachments(
  inputs: SupportAttachmentUpload[] | undefined,
): PrepareSupportAttachmentsResult {
  const list = inputs ?? [];
  if (list.length === 0) return { ok: true, data: [] };
  if (list.length > MAX_SUPPORT_ATTACHMENTS) {
    return {
      ok: false,
      error: `حداکثر ${MAX_SUPPORT_ATTACHMENTS} فایل در هر پیام مجاز است.`,
    };
  }
  const prepared: PreparedSupportAttachment[] = [];
  let total = 0;
  for (const input of list) {
    const parsed = parseSupportAttachment(input);
    if (!parsed.ok) return parsed;
    total += parsed.data.size;
    if (total > MAX_SUPPORT_ATTACHMENT_BYTES) {
      return {
        ok: false,
        error: "حجم مجموع فایل‌ها نباید بیشتر از ۵ مگابایت باشد.",
      };
    }
    prepared.push(parsed.data);
  }
  return { ok: true, data: prepared };
}

export type SupportAttachmentDownload = {
  id: string;
  ticketId: string;
  studentId: string;
  name: string;
  mime: string;
  size: number;
  data: string;
};

export async function getSupportAttachment(
  attachmentId: string,
): Promise<SupportAttachmentDownload | null> {
  const row = await env.DB.prepare(
    `SELECT a.id, a.ticket_id, t.student_id, a.file_name, a.mime, a.size, a.data
     FROM support_ticket_attachments a
     JOIN support_tickets t ON t.id = a.ticket_id
     WHERE a.id = ?`,
  )
    .bind(attachmentId)
    .first<{
      id: string;
      ticket_id: string;
      student_id: string;
      file_name: string;
      mime: string;
      size: number;
      data: string;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    ticketId: row.ticket_id,
    studentId: row.student_id,
    name: row.file_name,
    mime: row.mime,
    size: row.size,
    data: row.data,
  };
}
