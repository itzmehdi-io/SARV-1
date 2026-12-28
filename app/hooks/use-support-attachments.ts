"use client";

import { useCallback, useRef, useState } from "react";
import {
  MAX_SUPPORT_ATTACHMENT_BYTES,
  MAX_SUPPORT_ATTACHMENTS,
} from "~/shared/constants";
import type { SupportAttachmentUpload } from "~/shared/types";
import { compressImageToLimit } from "~/lib/image-compress";

export type PendingSupportAttachment = {
  id: string;
  name: string;
  size: number;
  mime: string;
  file: File;
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Pending file attachments for a chat composer. Files are held only in memory
 * (no preview is rendered), images over the 5 MB cap are compressed before
 * being accepted, and base64 payloads are built when the message is sent.
 */
export function useSupportAttachments() {
  const [files, setFilesState] = useState<PendingSupportAttachment[]>([]);
  const filesRef = useRef<PendingSupportAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const commit = useCallback(
    (
      updater: (
        current: PendingSupportAttachment[],
      ) => PendingSupportAttachment[],
    ) => {
      const next = updater(filesRef.current);
      filesRef.current = next;
      setFilesState(next);
    },
    [],
  );

  const addFile = useCallback(
    async (selected: File) => {
      setError(null);
      if (selected.size <= 0) {
        setError("فایل خالی قابل ارسال نیست.");
        return;
      }
      if (filesRef.current.length >= MAX_SUPPORT_ATTACHMENTS) {
        setError(`حداکثر ${MAX_SUPPORT_ATTACHMENTS} فایل در هر پیام مجاز است.`);
        return;
      }

      // Mirror of the server allowlist (images/PDF/text) so the member hears
      // about a rejected type before uploading it; the server re-checks the
      // actual bytes regardless.
      const allowedType =
        /^(image\/(jpeg|png|webp|gif|bmp|avif|heic|heif)|application\/pdf|text\/plain)$/.test(
          selected.type,
        ) ||
        (!selected.type &&
          /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|pdf|txt)$/i.test(
            selected.name,
          ));
      if (!allowedType) {
        setError("فقط تصویر، PDF یا فایل متنی قابل ارسال است.");
        return;
      }

      setBusy(true);
      try {
        let next = selected;
        if (selected.size > MAX_SUPPORT_ATTACHMENT_BYTES) {
          const isImage =
            selected.type.startsWith("image/") ||
            /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(selected.name);
          if (!isImage) {
            setError("حجم فایل نباید بیشتر از ۵ مگابایت باشد.");
            return;
          }
          next = await compressImageToLimit(
            selected,
            MAX_SUPPORT_ATTACHMENT_BYTES,
          );
          if (next.size > MAX_SUPPORT_ATTACHMENT_BYTES) {
            setError(
              "حجم تصویر پس از فشرده‌سازی هم بیشتر از ۵ مگابایت شد. تصویر کوچک‌تری انتخاب کنید.",
            );
            return;
          }
        }
        if (filesRef.current.length >= MAX_SUPPORT_ATTACHMENTS) {
          setError(
            `حداکثر ${MAX_SUPPORT_ATTACHMENTS} فایل در هر پیام مجاز است.`,
          );
          return;
        }
        const total = filesRef.current.reduce(
          (sum, item) => sum + item.size,
          0,
        );
        if (total + next.size > MAX_SUPPORT_ATTACHMENT_BYTES) {
          setError("حجم مجموع فایل‌های پیوست نباید بیشتر از ۵ مگابایت باشد.");
          return;
        }
        const item: PendingSupportAttachment = {
          id: crypto.randomUUID(),
          name: next.name,
          size: next.size,
          mime: next.type || "application/octet-stream",
          file: next,
        };
        commit((current) => [...current, item]);
      } catch {
        setError("فشرده‌سازی تصویر ممکن نشد. تصویر کوچک‌تری انتخاب کنید.");
      } finally {
        setBusy(false);
      }
    },
    [commit],
  );

  const removeFile = useCallback(
    (id: string) => {
      setError(null);
      commit((current) => current.filter((item) => item.id !== id));
    },
    [commit],
  );

  const clear = useCallback(() => {
    setError(null);
    commit(() => []);
  }, [commit]);

  const buildPayloads = useCallback(async (): Promise<
    SupportAttachmentUpload[] | null
  > => {
    setError(null);
    try {
      return await Promise.all(
        filesRef.current.map(async (item) => {
          const bytes = new Uint8Array(await item.file.arrayBuffer());
          return {
            name: item.name,
            mime: item.mime,
            data: bytesToBase64(bytes),
          };
        }),
      );
    } catch {
      setError("خواندن فایل ممکن نشد.");
      return null;
    }
  }, []);

  return {
    files,
    busy,
    error,
    addFile,
    removeFile,
    clear,
    buildPayloads,
  };
}
