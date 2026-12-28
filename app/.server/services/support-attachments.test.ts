import { describe, expect, it } from "vitest";
import {
  parseSupportAttachment,
  sanitizeSupportFileName,
  sniffSupportAttachmentType,
} from "./support-attachments";

/**
 * Ticket attachments are allowlisted by content, not by the client's claimed
 * name/MIME: images, PDF and plain text only.
 */

function upload(bytes: number[] | string, name = "file.bin", mime = "") {
  const raw =
    typeof bytes === "string"
      ? String.fromCharCode(...new TextEncoder().encode(bytes))
      : String.fromCharCode(...bytes);
  return { name, mime, data: btoa(raw) };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10];
const GIF = [..."GIF89a"].map((c) => c.charCodeAt(0));
const EXE = [0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]; // MZ header

describe("support attachment allowlist", () => {
  it("accepts images, PDF and plain text, storing the sniffed MIME", () => {
    expect(parseSupportAttachment(upload(PNG, "a.png"))).toMatchObject({
      ok: true,
      data: { mime: "image/png" },
    });
    expect(parseSupportAttachment(upload(JPEG, "a.jpg"))).toMatchObject({
      ok: true,
      data: { mime: "image/jpeg" },
    });
    expect(parseSupportAttachment(upload(GIF, "a.gif"))).toMatchObject({
      ok: true,
      data: { mime: "image/gif" },
    });
    expect(
      parseSupportAttachment(upload("%PDF-1.7\n...", "a.pdf")),
    ).toMatchObject({ ok: true, data: { mime: "application/pdf" } });
    expect(
      parseSupportAttachment(upload("سلام دنیا\nخط دوم", "a.txt")),
    ).toMatchObject({ ok: true, data: { mime: "text/plain" } });
  });

  it("ignores the claimed name and MIME", () => {
    // Real PNG bytes wearing an .exe name and a lying MIME are stored as PNG.
    expect(
      parseSupportAttachment(
        upload(PNG, "evil.exe", "application/x-msdownload"),
      ),
    ).toMatchObject({ ok: true, data: { mime: "image/png" } });
  });

  it("rejects executables and markup however they are named", () => {
    expect(
      parseSupportAttachment(upload(EXE, "photo.png", "image/png")).ok,
    ).toBe(false);
    expect(
      parseSupportAttachment(
        upload(
          "<html><script>alert(1)</script></html>",
          "note.txt",
          "text/plain",
        ),
      ).ok,
    ).toBe(false);
    expect(
      parseSupportAttachment(upload("<svg onload=alert(1)>", "img.svg")).ok,
    ).toBe(false);
    expect(
      parseSupportAttachment(upload([0x50, 0x4b, 0x03, 0x04], "a.zip")).ok,
    ).toBe(false);
  });

  it("sniffs by bytes only", () => {
    expect(sniffSupportAttachmentType(new Uint8Array(PNG))).toBe("image/png");
    expect(sniffSupportAttachmentType(new Uint8Array(EXE))).toBeNull();
  });

  it("strips bidi overrides from file names", () => {
    expect(sanitizeSupportFileName("report\u202efdp.exe")).toBe(
      "reportfdp.exe",
    );
    expect(sanitizeSupportFileName("a/b\\c.txt")).toBe("a_b_c.txt");
  });
});
