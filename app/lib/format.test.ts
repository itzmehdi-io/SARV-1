import { describe, expect, it } from "vitest";
import { formatMoneyInput, parseMoney } from "./format";

describe("money digit handling", () => {
  it("parses Persian, Arabic-Indic and grouped digits", () => {
    expect(parseMoney("۱۲۳٬۴۵۶")).toBe(123456);
    expect(parseMoney("١٢٣,٤٥٦")).toBe(123456);
    expect(parseMoney(" 1,234,567 ")).toBe(1234567);
  });

  it("formats Persian and Arabic-Indic digits as grouped ASCII", () => {
    expect(formatMoneyInput("۱۲۳۴۵۶۷")).toBe("1,234,567");
    expect(formatMoneyInput("١٢٣٤٥٦٧")).toBe("1,234,567");
  });
});
