import { useState } from "react";
import { Button } from "./ui";
import type { IconName } from "./icons";

/**
 * Downloads a report as a file without leaving the current page. Using a
 * normal link made mobile browsers navigate to the download URL, so returning
 * to the report triggered the file again; here the file is fetched as a blob
 * and saved, keeping the user where they were.
 */
export function ExportButton({
  href,
  label = "خروجی اکسل",
  icon = "download",
}: {
  href: string;
  label?: string;
  icon?: IconName;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(href, { credentials: "same-origin" });
      if (!response.ok) throw new Error("export failed");

      const disposition = response.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/i.exec(disposition);
      const filename = match?.[1] || "report.xlsx";

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("دریافت فایل ناموفق بود؛ لطفاً دوباره تلاش کنید.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button type="button" icon={icon} loading={busy} onClick={download}>
        {label}
      </Button>
      {error ? (
        <span className="text-[0.625rem] font-semibold text-danger-600">{error}</span>
      ) : null}
    </div>
  );
}
