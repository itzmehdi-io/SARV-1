import type { Route } from "./+types/support.attachments.$id";
import { getSessionUser } from "~/.server/session";
import {
  ALLOWED_SUPPORT_ATTACHMENT_MIMES,
  getSupportAttachment,
  sanitizeSupportFileName,
} from "~/.server/services/support-attachments";
import { base64ToBytes } from "~/.server/services/receipts";

function contentDisposition(name: string): string {
  const fallback =
    name
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "_")
      .slice(0, 120) || "attachment";
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await getSessionUser(request);
  if (!user) {
    throw new Response("برای دریافت فایل وارد حساب شوید.", { status: 401 });
  }
  const attachment = await getSupportAttachment(params.id);
  if (!attachment) {
    throw new Response("فایل پیدا نشد.", { status: 404 });
  }
  if (user.role === "student" && attachment.studentId !== user.studentId) {
    throw new Response("دسترسی به این فایل ندارید.", { status: 403 });
  }
  const bytes = base64ToBytes(attachment.data);
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  // Rows stored before the upload allowlist can carry any claimed MIME or a
  // bidi-spoofed name; they still download, but never served back verbatim.
  const mime = (ALLOWED_SUPPORT_ATTACHMENT_MIMES as readonly string[]).includes(
    attachment.mime,
  )
    ? attachment.mime
    : "application/octet-stream";
  return new Response(body, {
    headers: {
      "Content-Type": mime,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": contentDisposition(
        sanitizeSupportFileName(attachment.name),
      ),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // Even if a browser renders the download inline, it gets an opaque
      // origin with no script execution.
      "Content-Security-Policy": "sandbox",
    },
  });
}
