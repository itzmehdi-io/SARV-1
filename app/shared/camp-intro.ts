/** Editable content of the "معرفی کمپ مطالعاتی" section on the home page. */
export type CampIntroBox = {
  id: string;
  title: string;
  description: string;
};

export type CampGalleryImage = {
  id: string;
  /** 16:9 image stored as a data URL. */
  src: string;
  /** Optional text shown below the image in the slider (empty = hidden). */
  caption: string;
};

/** Default boxes mirror the section that was previously hard-coded on home. */
export const DEFAULT_CAMP_INTRO_BOXES: CampIntroBox[] = [
  {
    id: "attendance",
    title: "حضور هوشمند",
    description: "ثبت سریع ورود و خروج با کارت و پیگیری زنده وضعیت.",
  },
  {
    id: "halls",
    title: "چهار سالن مطالعه",
    description: "نقشهٔ دقیق صندلی‌ها و انتخاب صندلی دلخواه.",
  },
  {
    id: "card",
    title: "کارت عضویت",
    description: "کارت چاپی با بارکد دائمی برای کنترل اعتبار.",
  },
];

export const CAMP_INTRO_MAX_BOXES = 20;
export const CAMP_GALLERY_MAX_IMAGES = 12;
/** Every gallery image is cropped to this aspect ratio. */
export const CAMP_GALLERY_ASPECT = 16 / 9;
export const CAMP_GALLERY_MAX_DATA_URL = 1_500_000;
/** Total title + description length above which a box spans two columns. */
export const CAMP_INTRO_WIDE_THRESHOLD = 110;

export function isCampIntroBoxWide(box: CampIntroBox): boolean {
  const length =
    Array.from(box.title.trim()).length +
    Array.from(box.description.trim()).length;
  return length > CAMP_INTRO_WIDE_THRESHOLD;
}

/**
 * Smart card width for the intro boxes:
 * - short boxes sit four per row on large screens (two on tablets),
 * - wide boxes take half a row on large screens so they end up two per row,
 * - flex-wrap + grow fills each row using whichever sizes are present, so a
 *   final shorter row always stretches to the full width.
 */
export function campIntroBoxWidthClass(box: CampIntroBox): string {
  return isCampIntroBoxWide(box)
    ? "basis-full grow lg:basis-[calc(50%_-_0.375rem)]"
    : "basis-full grow sm:basis-[calc(50%_-_0.375rem)] lg:basis-[calc(25%_-_0.5625rem)]";
}
