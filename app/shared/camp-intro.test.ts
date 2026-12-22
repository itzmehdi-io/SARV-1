import { describe, expect, it } from "vitest";
import {
  CAMP_GALLERY_MAX_DATA_URL,
  CAMP_GALLERY_MAX_IMAGES,
  CAMP_INTRO_MAX_BOXES,
  DEFAULT_CAMP_INTRO_BOXES,
  campIntroBoxWidthClass,
  isCampIntroBoxWide,
} from "./camp-intro";
import { campIntroSchema } from "./schemas";

const pixel =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=";

describe("camp intro schema", () => {
  it("accepts editable boxes and defaults an omitted gallery caption to empty", () => {
    const result = campIntroSchema.safeParse({
      boxes: [{ id: "box-1", title: "عنوان", description: "توضیح" }],
      gallery: [{ id: "img-1", src: pixel }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.gallery[0].caption).toBe("");
    }
  });

  it("rejects empty boxes, non-image gallery payloads and over-limit lists", () => {
    expect(
      campIntroSchema.safeParse({
        boxes: [{ id: "box-1", title: " ", description: "توضیح" }],
        gallery: [],
      }).success,
    ).toBe(false);
    expect(
      campIntroSchema.safeParse({
        boxes: [],
        gallery: [{ id: "img-1", src: "https://example.com/a.jpg", caption: "" }],
      }).success,
    ).toBe(false);
    expect(
      campIntroSchema.safeParse({
        boxes: Array.from({ length: CAMP_INTRO_MAX_BOXES + 1 }, (_, index) => ({
          id: `box-${index}`,
          title: "عنوان",
          description: "توضیح",
        })),
        gallery: [],
      }).success,
    ).toBe(false);
    expect(
      campIntroSchema.safeParse({
        boxes: [],
        gallery: Array.from({ length: CAMP_GALLERY_MAX_IMAGES + 1 }, (_, index) => ({
          id: `img-${index}`,
          src: pixel,
          caption: "",
        })),
      }).success,
    ).toBe(false);
    expect(
      campIntroSchema.safeParse({
        boxes: [],
        gallery: [
          {
            id: "img-1",
            src: `data:image/png;base64,${"A".repeat(CAMP_GALLERY_MAX_DATA_URL)}`,
            caption: "",
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("camp intro layout", () => {
  it("keeps the default boxes compact so four fit in one large-screen row", () => {
    for (const box of DEFAULT_CAMP_INTRO_BOXES) {
      expect(isCampIntroBoxWide(box)).toBe(false);
      const className = campIntroBoxWidthClass(box);
      expect(className).toContain("grow");
      expect(className).toContain("lg:basis-[calc(25%_-_0.5625rem)]");
    }
  });

  it("makes long boxes span half a row (two per row) on large screens", () => {
    const wideBox = {
      id: "wide",
      title: "عنوان طولانی",
      description: "توضیح ".repeat(30),
    };
    expect(isCampIntroBoxWide(wideBox)).toBe(true);
    const className = campIntroBoxWidthClass(wideBox);
    expect(className).toContain("basis-full");
    expect(className).toContain("lg:basis-[calc(50%_-_0.375rem)]");
    expect(className).not.toContain("25%");
  });
});
