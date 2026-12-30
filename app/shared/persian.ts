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

/* ---------- bank card ---------- */

/** 16 Latin digits at most; Persian/Arabic digits, spaces and dashes are stripped. */
export function normalizeCardNumber(input: string): string {
  return toAsciiDigits(input).replace(/\D/g, "").slice(0, 16);
}

/** «۶۰۳۷ ۹۹۱۱ ۲۲۳۳ ۴۴۵۵» — Persian digits in four groups. */
export function formatCardNumber(input: string): string {
  const digits = normalizeCardNumber(input);
  return toPersianDigits(digits.replace(/(.{4})/g, "$1 ").trim());
}

/**
 * First six digits (BIN / پیش‌شماره) of Iranian bank cards. Merged banks
 * (انصار، قوامین، حکمت، مهر اقتصاد، کوثر) now issue under سپه.
 */
const CARD_BINS: Record<string, string> = {
  "603799": "ملی", "589210": "سپه", "627381": "سپه", "639599": "سپه",
  "636949": "سپه", "639370": "سپه", "505801": "سپه", "627648": "توسعه صادرات",
  "207177": "توسعه صادرات", "627961": "صنعت و معدن", "603770": "کشاورزی",
  "639217": "کشاورزی", "628023": "مسکن", "627760": "پست بانک",
  "502908": "توسعه تعاون", "627412": "اقتصاد نوین", "622106": "پارسیان",
  "639194": "پارسیان", "627884": "پارسیان", "502229": "پاسارگاد",
  "639347": "پاسارگاد", "627488": "کارآفرین", "502910": "کارآفرین",
  "621986": "سامان", "639346": "سینا", "639607": "سرمایه", "636214": "آینده",
  "502806": "شهر", "504706": "شهر", "502938": "دی", "603769": "صادرات",
  "610433": "ملت", "991975": "ملت", "627353": "تجارت", "585983": "تجارت",
  "589463": "رفاه کارگران", "504172": "رسالت", "606373": "قرض‌الحسنه مهر ایران",
  "628157": "مؤسسه توسعه", "505785": "ایران زمین", "505416": "گردشگری",
  "606256": "مؤسسه ملل", "585947": "خاورمیانه", "581874": "ایران‌ونزوئلا",
  "636795": "بانک مرکزی", "507677": "مؤسسه نور",
};

/** Bank name from the first six digits of the card, or null while unknown. */
export function cardBank(input: string): string | null {
  const digits = normalizeCardNumber(input);
  if (digits.length < 6) return null;
  return CARD_BINS[digits.slice(0, 6)] ?? null;
}

/** «ملت» → «بانک ملت»; names already carrying بانک/مؤسسه are left alone. */
export function bankLabel(name: string): string {
  return /بانک|مؤسسه/.test(name) ? name : `بانک ${name}`;
}

/** Luhn check for 16-digit bank cards. */
export function isCardNumber(input: string): boolean {
  const digits = normalizeCardNumber(input);
  if (digits.length !== 16) return false;
  let sum = 0;
  for (let i = 0; i < 16; i += 1) {
    let n = Number(digits[i]);
    if (i % 2 === 0) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/* ---------- sheba (IBAN) ---------- */

/**
 * Iranian Sheba: `IR` + 24 digits at most. Accepts Persian/Arabic digits,
 * lowercase/uppercase IR, spaces and dashes; a bare digit string gets `IR`.
 */
export function normalizeSheba(input: string): string {
  const cleaned = toAsciiDigits(input)
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");
  if (!cleaned) return "";
  const hasPrefix = cleaned.startsWith("IR");
  const digits = (hasPrefix ? cleaned.slice(2) : cleaned)
    .replace(/\D/g, "")
    .slice(0, 24);
  if (hasPrefix && !digits) return "IR";
  return digits ? `IR${digits}` : "";
}

/** «IR12 0120 0000 0000 1234 5678 90» — grouped while typing, too. */
export function formatSheba(input: string): string {
  const normalized = normalizeSheba(input);
  if (!normalized) return "";
  const digits = normalized.slice(2);
  if (!digits) return "IR";
  const groups = [
    digits.slice(0, 2),
    digits.slice(2, 6),
    digits.slice(6, 10),
    digits.slice(10, 14),
    digits.slice(14, 18),
    digits.slice(18, 22),
    digits.slice(22, 24),
  ].filter(Boolean);
  return `IR${groups.join(" ")}`;
}

/**
 * Full Iranian Sheba (`IR` + 24 digits) with a valid IBAN check digit
 * (mod-97 === 1), so a one-digit typo is rejected instead of shown to members.
 */
export function isSheba(input: string): boolean {
  const normalized = normalizeSheba(input);
  if (!/^IR\d{24}$/.test(normalized)) return false;
  // Move country + check digits to the end; I=18, R=27.
  const rearranged = `${normalized.slice(4)}1827${normalized.slice(2, 4)}`;
  let remainder = 0;
  for (const ch of rearranged) {
    remainder = (remainder * 10 + Number(ch)) % 97;
  }
  return remainder === 1;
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
