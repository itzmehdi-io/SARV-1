import { describe, expect, it } from "vitest";
import { buildXlsx } from "../export/xlsx";
import { parseStudentsXlsx } from "./students-xlsx";

function template(rows: Array<Array<string | number>>) {
  return buildXlsx([
    {
      name: "اعضا",
      columns: [
        { header: "کد ملی" },
        { header: "نام" },
        { header: "نام خانوادگی" },
        { header: "شماره تماس" },
        { header: "پایه" },
        { header: "مدرسه" },
        { header: "شماره صندلی" },
      ],
      rows,
    },
  ]);
}

describe("parseStudentsXlsx", () => {
  it("reads rows from a generated template", () => {
    const bytes = template([
      ["0012345678", "علی", "رضایی", "09121234567", "دهم", "شهید بهشتی", 11],
      ["۰۰۱۲۳۴۵۶۷۹", "مریم", "احمدی", "", "یازدهم", "", 12],
      [12345680, "سارا", "کریمی", 9121234567, "", "", 13],
    ]);
    const parsed = parseStudentsXlsx(
      bytes.slice().buffer as ArrayBuffer,
    );
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toMatchObject({
      nationalId: "0012345678",
      firstName: "علی",
      lastName: "رضایی",
      phone: "09121234567",
      grade: "دهم",
      school: "شهید بهشتی",
      seatNo: "11",
    });
    expect(parsed.rows[1].nationalId).toBe("0012345679");
    expect(parsed.rows[1].seatNo).toBe("12");
    expect(parsed.rows[2]).toMatchObject({
      nationalId: "0012345680",
      phone: "09121234567",
      seatNo: "13",
    });
  });

  it("keeps rows with a blank seat cell (seatless members)", () => {
    const parsed = parseStudentsXlsx(
      template([
        ["0012345678", "علی", "رضایی", "", "", "دبیرستان شهید دستغیب 1", ""],
        ["0012345679", "مریم", "احمدی", "", "", "", 12],
      ])
        .slice()
        .buffer as ArrayBuffer,
    );
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].seatNo).toBe("");
    expect(parsed.rows[1].seatNo).toBe("12");
  });

  it("accepts a file without a seat column at all", () => {
    const bytes = buildXlsx([
      {
        name: "اعضا",
        columns: [
          { header: "کد ملی" },
          { header: "نام" },
          { header: "نام خانوادگی" },
        ],
        rows: [["0012345678", "علی", "رضایی"]],
      },
    ]);
    const parsed = parseStudentsXlsx(bytes.slice().buffer as ArrayBuffer);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].seatNo).toBe("");
  });

  it("skips blank rows", () => {
    const parsed = parseStudentsXlsx(
      template([
        ["0012345678", "علی", "رضایی", "", "", "", 11],
        ["", "", "", "", "", "", ""],
        ["0012345679", "مریم", "احمدی", "", "", "", 12],
      ])
        .slice()
        .buffer as ArrayBuffer,
    );
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.skipped).toBe(1);
  });
});
