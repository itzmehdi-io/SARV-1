const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function toAsciiDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const p = PERSIAN_DIGITS.indexOf(ch);
    const a = ARABIC_DIGITS.indexOf(ch);
    if (p >= 0) out += String(p);
    else if (a >= 0) out += String(a);
    else out += ch;
  }
  return out;
}

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

/** Search-friendly normalization: folds Arabic/Persian variants and removes diacritics. */
export function normalizeName(input: string): string {
  return input
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[أإٱآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/[ـ\u064B-\u065F\u0670]/g, "")
    .replace(/[\u200B-\u200F\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Client-side search key: folds Arabic/Persian letters, removes diacritics and
 * normalizes Persian/Arabic digits to ASCII, matching server-side search.
 */
export function normalizeSearchText(input: string): string {
  return normalizeName(toAsciiDigits(input));
}

/** LIKE pattern for a user search term: normalized like name_norm, wildcards escaped. */
export function searchLikePattern(query: string): string {
  const normalized = normalizeSearchText(query.trim());
  return `%${normalized.replace(/[\\%_]/g, "\\$&")}%`;
}

export function normalizeNationalId(input: string): string {
  return toAsciiDigits(input).replace(/[\s-]/g, "");
}

const SORT_ORDER = [
  "آ",
  "ا",
  "ب",
  "پ",
  "ت",
  "ث",
  "ج",
  "چ",
  "ح",
  "خ",
  "د",
  "ذ",
  "ر",
  "ز",
  "ژ",
  "س",
  "ش",
  "ص",
  "ض",
  "ط",
  "ظ",
  "ع",
  "غ",
  "ف",
  "ق",
  "ک",
  "گ",
  "ل",
  "م",
  "ن",
  "و",
  "ه",
  "ی",
];

const SORT_INDEX: Record<string, number> = Object.fromEntries(
  SORT_ORDER.map((ch, i) => [ch, i + 1]),
);

const SORT_VARIANTS: Record<string, string> = {
  ي: "ی",
  ى: "ی",
  ك: "ک",
  أ: "ا",
  إ: "ا",
  ٱ: "ا",
  ة: "ه",
  ؤ: "و",
  ئ: "ی",
};

/**
 * Builds an ASCII key that sorts lexicographically in Persian alphabet order.
 * This keeps SQLite/D1 ordering correct without a custom collation.
 */
export function buildSortKey(lastName: string, firstName: string): string {
  return `${encodeNamePart(lastName)} ${encodeNamePart(firstName)}`;
}

function encodeNamePart(input: string): string {
  const cleaned = input
    .replace(/[ـ\u064B-\u065F\u0670]/g, "")
    .replace(/[\u200B-\u200F\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  let out = "";
  for (const raw of cleaned) {
    const ch = SORT_VARIANTS[raw] ?? raw;
    if (ch === " ") {
      out += "00";
    } else if (SORT_INDEX[ch] !== undefined) {
      out += String(SORT_INDEX[ch]).padStart(2, "0");
    } else if (/[a-z]/.test(ch)) {
      out += `40${ch}`;
    } else if (/[0-9]/.test(ch)) {
      out += `41${ch}`;
    } else {
      out += `90${ch.codePointAt(0)!.toString(16).padStart(4, "0")}`;
    }
  }
  return out || "99";
}

export function compareSortKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
