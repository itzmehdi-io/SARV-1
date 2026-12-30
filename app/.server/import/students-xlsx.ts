import { strFromU8, unzipSync } from "fflate";
import { toAsciiDigits, normalizeName } from "~/shared/persian";

export type StudentImportRow = {
  rowNumber: number;
  nationalId: string;
  firstName: string;
  lastName: string;
  phone: string;
  grade: string;
  school: string;
  seatNo: string;
};

export type ParsedStudentsFile = {
  rows: StudentImportRow[];
  skipped: number;
};

const HEADER_ALIASES: Record<keyof Omit<StudentImportRow, "rowNumber">, string[]> = {
  nationalId: ["کد ملی", "کدملی", "شماره ملی", "کد ملی دانش آموز", "nationalid", "national id"],
  firstName: ["نام", "نام کوچک", "firstname", "first name"],
  lastName: ["نام خانوادگی", "نام‌خانوادگی", "نام خانودگی", "فامیل", "lastname", "last name"],
  phone: ["شماره تماس", "شماره همراه", "تلفن", "موبایل", "همراه", "phone", "mobile"],
  grade: ["پایه", "پایه تحصیلی", "پایه‌تحصیلی", "grade"],
  school: ["مدرسه", "دبیرستان", "school"],
  seatNo: ["شماره صندلی", "شماره‌صندلی", "صندلی", "seat", "seatno", "seat no"],
};

function normalizeHeader(value: string): string {
  return normalizeName(toAsciiDigits(value))
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/[_\-\s.]+/g, " ")
    .trim();
}

function codePointOrEmpty(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return "";
  if (code >= 0xd800 && code <= 0xdfff) return "";
  return String.fromCodePoint(code);
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => codePointOrEmpty(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code: string) =>
      codePointOrEmpty(parseInt(code, 16)),
    )
    .replace(/&amp;/g, "&");
}

function stripTags(value: string): string {
  return decodeXml(value.replace(/<[^>]*>/g, ""));
}

function parseSharedStrings(files: Record<string, Uint8Array>): string[] {
  const raw = files["xl/sharedStrings.xml"];
  if (!raw) return [];
  const xml = strFromU8(raw);
  const values: string[] = [];
  for (const match of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const text = [...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
      .map((part) => stripTags(part[1]))
      .join("");
    values.push(text);
  }
  return values;
}

const MAX_CELLS = 60_000;
const MAX_ROWS = 5_000;

function parseSheetCells(xml: string, shared: string[]): Map<string, string> {
  const cells = new Map<string, string>();
  for (const match of xml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
    const attrs = match[1];
    const body = match[2];
    const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1];
    if (!ref) continue;
    const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
    let value = "";
    if (type === "inlineStr") {
      value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
        .map((part) => stripTags(part[1]))
        .join("");
    } else {
      const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
      if (type === "s") {
        const index = Number(raw);
        value = shared[index] ?? "";
      } else {
        value = decodeXml(raw);
      }
    }
    value = value.trim();
    if (value !== "") {
      if (cells.size >= MAX_CELLS) {
        throw new Error("فایل اکسل بیش از حد بزرگ است.");
      }
      cells.set(ref, value);
    }
  }
  return cells;
}

function columnIndex(ref: string): number {
  const letters = /^([A-Z]+)/.exec(ref)?.[1] ?? "A";
  let index = 0;
  for (const char of letters) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return index - 1;
}

function rowIndex(ref: string): number {
  return Number(/\d+$/.exec(ref)?.[0] ?? "0");
}

function cleanCell(value: string): string {
  let text = toAsciiDigits(value)
    .replace(/[\u200e\u200f\u00a0]/g, " ")
    .trim();
  if (/^-?\d+(\.\d+)?E[+-]?\d+$/i.test(text)) {
    const asNumber = Number(text);
    if (Number.isFinite(asNumber)) text = asNumber.toFixed(0);
  }
  if (/^\d+\.0+$/.test(text)) text = text.replace(/\.0+$/, "");
  return text;
}

export function parseStudentsXlsx(data: ArrayBuffer): ParsedStudentsFile {
  let files: Record<string, Uint8Array>;
  try {
    // Only the sheet + shared strings are needed. Filtering by declared
    // uncompressed size stops a zip bomb from expanding in memory: the
    // 5 MB upload cap is the *compressed* size.
    const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
    files = unzipSync(new Uint8Array(data), {
      filter: (file) =>
        (file.name === "xl/sharedStrings.xml" ||
          /^xl\/worksheets\/sheet[^/]*\.xml$/.test(file.name)) &&
        file.originalSize <= MAX_ENTRY_BYTES,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("بیش از حد")) throw error;
    throw new Error("فایل اکسل معتبر نیست. لطفاً فایل xlsx دانلودشده از همین صفحه را استفاده کنید.");
  }

  const sheetRaw =
    files["xl/worksheets/sheet1.xml"] ??
    Object.entries(files).find(([name]) => name.startsWith("xl/worksheets/sheet"))?.[1];
  if (!sheetRaw) {
    throw new Error("کاربرگ فایل اکسل پیدا نشد.");
  }

  const xml = strFromU8(sheetRaw);
  const cells = parseSheetCells(xml, parseSharedStrings(files));
  if (cells.size === 0) return { rows: [], skipped: 0 };

  let headerRow = Number.POSITIVE_INFINITY;
  let lastRow = 0;
  for (const ref of cells.keys()) {
    const row = rowIndex(ref);
    if (row < headerRow) headerRow = row;
    if (row > lastRow) lastRow = row;
  }
  if (lastRow - headerRow > MAX_ROWS) {
    throw new Error("تعداد ردیف‌های فایل اکسل بیش از حد مجاز است.");
  }

  const columnFor = new Map<keyof Omit<StudentImportRow, "rowNumber">, number>();
  for (const [ref, value] of cells) {
    if (rowIndex(ref) !== headerRow) continue;
    const header = normalizeHeader(value);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES) as Array<
      [keyof Omit<StudentImportRow, "rowNumber">, string[]]
    >) {
      if (columnFor.has(field)) continue;
      const normalizedAliases = aliases.map(normalizeHeader);
      if (normalizedAliases.includes(header)) {
        columnFor.set(field, columnIndex(ref));
        break;
      }
    }
  }

  // Seat column itself is optional too: members without a seat yet are
  // imported seatless (blank cell or no seat column at all).
  const required: Array<keyof Omit<StudentImportRow, "rowNumber">> = [
    "nationalId",
    "firstName",
    "lastName",
  ];
  for (const field of required) {
    if (!columnFor.has(field)) {
      const labels: Record<string, string> = {
        nationalId: "کد ملی",
        firstName: "نام",
        lastName: "نام خانوادگی",
      };
      throw new Error(`ستون «${labels[field]}» در فایل اکسل پیدا نشد.`);
    }
  }

  const rows: StudentImportRow[] = [];
  let skipped = 0;

  for (let row = headerRow + 1; row <= lastRow; row += 1) {
    const get = (field: keyof Omit<StudentImportRow, "rowNumber">) => {
      const col = columnFor.get(field);
      if (col === undefined) return "";
      let letters = "";
      for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
        letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
      }
      const ref = `${letters}${row}`;
      return cleanCell(cells.get(ref) ?? "");
    };
    const nationalIdRaw = get("nationalId");
    const nationalId = /^\d{1,9}$/.test(nationalIdRaw)
      ? nationalIdRaw.padStart(10, "0")
      : nationalIdRaw;
    const firstName = get("firstName");
    const lastName = get("lastName");
    const seatNo = get("seatNo");
    const phoneRaw = get("phone");
    const phone = /^9\d{9}$/.test(phoneRaw) ? `0${phoneRaw}` : phoneRaw;
    if (!nationalId && !firstName && !lastName && !seatNo) {
      skipped += 1;
      continue;
    }
    rows.push({
      rowNumber: row,
      nationalId,
      firstName,
      lastName,
      phone,
      grade: get("grade"),
      school: get("school"),
      seatNo,
    });
  }

  return { rows, skipped };
}
