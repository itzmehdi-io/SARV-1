declare module "jalaali-js" {
  export function toJalaali(
    gy: number,
    gm: number,
    gd: number,
  ): { jy: number; jm: number; jd: number };
  export function toJalaali(date: Date): { jy: number; jm: number; jd: number };
  export function toGregorian(
    jy: number,
    jm: number,
    jd: number,
  ): { gy: number; gm: number; gd: number };
  export function isValidJalaaliDate(
    jy: number,
    jm: number,
    jd: number,
  ): boolean;
  export function isLeapJalaaliYear(jy: number): boolean;
  export function jalaaliMonthLength(jy: number, jm: number): number;
  export function jalCal(jy: number): {
    leap: number;
    gy: number;
    march: number;
  };
  export function j2d(jy: number, jm: number, jd: number): number;
  export function d2j(jdn: number): { jy: number; jm: number; jd: number };
  export function g2d(gy: number, gm: number, gd: number): number;
  export function d2g(jy: number, jm: number, jd: number): { gy: number; gm: number; gd: number };

  /**
   * `jalaali-js` is a CommonJS package with no ESM entry, so named imports are
   * resolved differently by Vite's dev server, by the production bundle and by
   * Node — and at least one of them always gets it wrong. Importing the whole
   * module and destructuring works in all three.
   */
  const api: {
    toJalaali: typeof toJalaali;
    toGregorian: typeof toGregorian;
    isValidJalaaliDate: typeof isValidJalaaliDate;
    isLeapJalaaliYear: typeof isLeapJalaaliYear;
    jalaaliMonthLength: typeof jalaaliMonthLength;
    jalCal: typeof jalCal;
    j2d: typeof j2d;
    d2j: typeof d2j;
    g2d: typeof g2d;
    d2g: typeof d2g;
  };
  export default api;
}
