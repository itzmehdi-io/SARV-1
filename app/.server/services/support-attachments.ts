import { env } from "~/.server/env";
import {
  MAX_SUPPORT_ATTACHMENT_BYTES,
  MAX_SUPPORT_ATTACHMENTS,
} from "~/shared/constants";
import type { SupportAttachmentUpload } from "~/shared/types";

export type PreparedSupportAttachment = {
  name: string;
  mime: string;
  size: number;
  data: string;
};

export type SupportAttachmentParseResult =
  | { ok: true; data: PreparedSupportAttachment }
  | { ok: false; error: string };

function sanitizeFileName(value: string): string {
  const cleaned = value
    .replace(/[\\/]+/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 180);
  return cleaned || "file";
}

function normalizeMime(value: string | undefined): string {
  const mime = (value ?? "").trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(mime)) {
    return mime.slice(0, 120);
  }
  return "application/octet-stream";
}

const MAX_BASE64_LENGTH = Math.ceil(MAX_SUPPORT_ATTACHMENT_BYTES / 3) * 4 + 64;

/** Validate a base64 upload and enforce the 5 MB raw-byte limit. */
export function parseSupportAttachment(
  input: SupportAttachmentUpload,
): SupportAttachmentParseResult {
  const name = sanitizeFileName(input.name ?? "");
  const mime = normalizeMime(input.mime);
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
