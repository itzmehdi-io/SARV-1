import { describe, expect, it } from "vitest";
import {
  bankLabel,
  cardBank,
  formatCardNumber,
  formatSheba,
  isCardNumber,
  isSheba,
  normalizeCardNumber,
  normalizeName,
  normalizeNationalId,
  normalizeSearchText,
  normalizeSheba,
  searchLikePattern,
  toAsciiDigits,
  toPersianDigits,
} from "./persian";

describe("digit conversion", () => {
  it("maps Persian and Arabic-Indic digits to ASCII", () => {
    expect(toAsciiDigits("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
    expect(toAsciiDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
    expect(toAsciiDigits("ab ۱۲ cd 3")).toBe("ab 12 cd 3");
  });

  it("maps ASCII digits (numbers or strings) to Persian", () => {
    expect(toPersianDigits(1405)).toBe("۱۴۰۵");
    expect(toPersianDigits("09:30")).toBe("۰۹:۳۰");
  });

  it("round-trips", () => {
    expect(toAsciiDigits(toPersianDigits("0123456789"))).toBe("0123456789");
  });
});

describe("normalizeName", () => {
  it("folds Arabic letter variants into Persian ones", () => {
    expect(normalizeName("علي")).toBe("علی");
    expect(normalizeName("كريم")).toBe("کریم");
  });

  it("drops diacritics and tatweel, collapses whitespace and zero-width chars", () => {
    expect(normalizeName("  محمّد   رضا ")).toBe("محمد رضا");
    expect(normalizeName("مح\u0640مد")).toBe("محمد");
    expect(normalizeName("علی\u200cرضا")).toBe("علی رضا");
  });

  it("lower-cases Latin text", () => {
    expect(normalizeName("  ALI  Reza ")).toBe("ali reza");
  });
});

describe("searchLikePattern", () => {
  it("wraps the normalized term and converts Persian digits", () => {
    expect(searchLikePattern(" علي ۱۲ ")).toBe("%علی 12%");
  });

  it("matches Persian-digit labels with ASCII digit queries and vice versa", () => {
    const label = normalizeSearchText("علی — صندلی ۱۵۸");
    expect(label.includes(normalizeSearchText("158"))).toBe(true);
    expect(
      normalizeSearchText("صندلی 158").includes(normalizeSearchText("۱۵۸")),
    ).toBe(true);
    expect(normalizeSearchText("علي ٠١٢")).toBe("علی 012");
  });

  it("escapes LIKE wildcards so they match literally", () => {
    expect(searchLikePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("normalizeNationalId", () => {
  it("accepts Persian digits, spaces and dashes", () => {
    expect(normalizeNationalId("۰۰۱۲-۳۴۵ ۶۷۸")).toBe("0012345678");
  });
});

describe("bank card helpers", () => {
  it("normalizes and formats card numbers", () => {
    expect(normalizeCardNumber("۶۱۰۴-۳۳۱۲ ۳۴۵۶ ۷۸۹۰")).toBe("6104331234567890");
    expect(normalizeCardNumber("6104331234567890123")).toBe("6104331234567890");
    expect(formatCardNumber("6104331234567890")).toBe(
      "۶۱۰۴ ۳۳۱۲ ۳۴۵۶ ۷۸۹۰",
    );
  });

  it("detects the bank from the first six digits", () => {
    expect(cardBank("6104331234567890")).toBe("ملت");
    expect(cardBank("۶۱۰۴۳۳")).toBe("ملت");
    expect(cardBank("603799")).toBe("ملی");
    expect(cardBank("61043")).toBeNull();
    expect(cardBank("1234561234567890")).toBeNull();
    expect(bankLabel("ملت")).toBe("بانک ملت");
    expect(bankLabel("پست بانک")).toBe("پست بانک");
    expect(bankLabel("مؤسسه ملل")).toBe("مؤسسه ملل");
  });

  it("checks 16-digit Luhn validity", () => {
    expect(isCardNumber("6104331234567890")).toBe(true);
    expect(isCardNumber("۶۱۰۴ ۳۳۱۲ ۳۴۵۶ ۷۸۹۰")).toBe(true);
    expect(isCardNumber("6104331234567891")).toBe(false);
    expect(isCardNumber("6037000000000000")).toBe(false);
    expect(isCardNumber("610433")).toBe(false);
  });
});

describe("sheba helpers", () => {
  it("normalizes Persian digits, spaces and a missing IR prefix", () => {
    expect(normalizeSheba("ir43-0120 0000 0000 0000 0000 01")).toBe(
      "IR430120000000000000000001",
    );
    expect(normalizeSheba(toPersianDigits("430120000000000000000001"))).toBe(
      "IR430120000000000000000001",
    );
    expect(normalizeSheba("")).toBe("");
  });

  it("formats in groups of four like a bank receipt", () => {
    expect(formatSheba("IR430120000000000000000001")).toBe(
      "IR43 0120 0000 0000 0000 0000 01",
    );
    expect(formatSheba("430120000000")).toBe("IR43 0120 0000 00");
    expect(formatSheba("")).toBe("");
  });

  it("checks the IR + 24 digits shape and the mod-97 check digit", () => {
    expect(isSheba("IR43 0120 0000 0000 0000 0000 01")).toBe(true);
    expect(isSheba("IR43012000000000000000000")).toBe(false);
    expect(isSheba("430120000000000000000001")).toBe(true);
    expect(isSheba("")).toBe(false);
    // One-digit typo and a wrong check digit both fail mod-97.
    expect(isSheba("IR430120000000000000000002")).toBe(false);
    expect(isSheba("IR440120000000000000000001")).toBe(false);
  });
});
