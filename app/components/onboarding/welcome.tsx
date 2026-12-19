import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Portal } from "../ui/overlay";
import { Icon } from "../icons";
import { BrandMark } from "../brand-mark";
import { cn } from "../ui";
import { toPersianDigits } from "~/shared/persian";
import type { OnboardingCard, TourRole, WelcomeSlide } from "./types";
import { Preview } from "./previews";

const ROLE_LABEL: Record<TourRole, string> = {
  member: "پنل اعضا",
  admin: "پنل مدیریت",
};

export function Welcome({
  role,
  slides,
  userName,
  card,
  onStart,
  onSkip,
}: {
  role: TourRole;
  slides: WelcomeSlide[];
  /** Shown on the sample membership card for the signed-in member. */
  userName?: string;
  /** The real membership card previewed on the card slide. */
  card?: OnboardingCard | null;
  onStart: () => void;
  onSkip: () => void;
}) {
  const [index, setIndex] = useState(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const slide = slides[index];
  const isLast = index >= slides.length - 1;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cardRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onSkip();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setIndex((current) => Math.min(slides.length - 1, current + 1));
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        setIndex((current) => Math.max(0, current - 1));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onSkip, slides.length]);

  if (!slide) return null;

  const trapFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const panel = cardRef.current;
    if (!panel) return;
    const items = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (active === first || active === panel) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <Portal>
    <div
      className="fixed inset-0 z-modal overflow-y-auto bg-scrim p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${ROLE_LABEL[role]} — خوش آمدید`}
    >
      <div className="flex min-h-full items-center justify-center">
        <div
          ref={cardRef}
          tabIndex={-1}
          onKeyDown={trapFocus}
          className="onboard-card relative flex h-[calc(100dvh-1.5rem)] max-h-[56rem] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-ink-200 bg-card text-card-foreground shadow-modal outline-none md:h-auto md:max-h-none"
        >
          <button
            type="button"
            onClick={onSkip}
            aria-label="بستن"
            className="absolute end-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-xl bg-ink-100 text-ink-500 transition hover:bg-ink-200 hover:text-ink-800"
          >
            <Icon name="x" className="h-4 w-4" />
          </button>

          <div className="grid min-h-0 flex-1 md:grid-cols-[1.05fr_1fr]">
            {/* Content (right column in RTL) */}
            <div className="relative flex min-h-0 flex-col justify-between overflow-y-auto p-6 pt-16 sm:p-9 sm:pt-10 md:overflow-visible lg:p-11 lg:pt-12">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl bg-brand-700 text-white ring-1 ring-brand-800/20 lg:h-12 lg:w-12">
                    <BrandMark className="h-7 w-7 lg:h-8 lg:w-8" />
                  </span>
                  <div className="leading-tight">
                    <p className="text-[0.6875rem] font-extrabold text-ink-900 lg:text-xs">
                      سامانه هوشمند حضور و غیاب
                    </p>
                    <p className="mt-0.5 text-[0.625rem] font-medium text-ink-500 lg:text-[0.6875rem]">
                      {ROLE_LABEL[role]} · راهنمای شروع
                    </p>
                  </div>
                </div>

                <div key={slide.id} className="onboard-slide mt-7 lg:mt-9">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-[0.625rem] font-bold text-brand-700 ring-1 ring-inset ring-brand-100 lg:text-[0.6875rem]">
                    <Icon name={slide.icon} className="h-3.5 w-3.5" />
                    {slide.eyebrow}
                  </span>
                  <h1 className="mt-3 text-2xl font-extrabold leading-snug tracking-tight text-ink-900 sm:text-3xl lg:text-[2.125rem] lg:leading-tight">
                    {slide.title}
                  </h1>
                  <p className="mt-2.5 max-w-md text-xs leading-6 text-ink-500 sm:text-sm sm:leading-7 lg:text-[0.9375rem] lg:leading-8">
                    {slide.body}
                  </p>

                  <ul className="mt-5 space-y-2.5 lg:mt-6 lg:space-y-3">
                    {slide.points.map((point, pointIndex) => (
                      <li
                        key={point}
                        className="onboard-point flex items-center gap-2.5 text-[0.6875rem] font-semibold text-ink-700 sm:text-xs lg:text-[0.8125rem]"
                        style={{ animationDelay: `${120 + pointIndex * 70}ms` }}
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-700 ring-1 ring-inset ring-success-100 lg:h-[1.375rem] lg:w-[1.375rem]">
                          <Icon name="check" className="h-3 w-3" />
                        </span>
                        {point}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-8 lg:mt-10">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    {slides.map((item, itemIndex) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setIndex(itemIndex)}
                        aria-label={`مرحله ${toPersianDigits(itemIndex + 1)}`}
                        aria-current={itemIndex === index ? "step" : undefined}
                        className="group flex h-6 min-w-6 items-center justify-center rounded-full"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "h-2 rounded-full transition-all duration-300",
                            itemIndex === index
                              ? "w-6 bg-brand-700"
                              : "w-2 bg-ink-200 group-hover:bg-ink-300",
                          )}
                        />
                      </button>
                    ))}
                    <span className="ms-2 text-[0.625rem] font-semibold text-ink-500 lg:text-[0.6875rem]">
                      {toPersianDigits(index + 1)} از {toPersianDigits(slides.length)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onSkip}
                    className="text-[0.6875rem] font-semibold text-ink-500 transition hover:text-ink-700 lg:text-xs"
                  >
                    رد کردن
                  </button>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  {index > 0 ? (
                    <button
                      type="button"
                      onClick={() => setIndex((current) => Math.max(0, current - 1))}
                      className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-ink-300 bg-white px-4 text-xs font-bold text-ink-700 transition hover:border-brand-400 hover:text-brand-700 lg:h-12 lg:text-[0.8125rem]"
                    >
                      <Icon name="chevron-right" className="h-4 w-4" />
                      قبلی
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      if (isLast) onStart();
                      else setIndex((current) => Math.min(slides.length - 1, current + 1));
                    }}
                    className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 text-sm font-bold text-white shadow-lg shadow-brand-600/25 transition hover:bg-brand-800 active:scale-[0.99] lg:h-12 lg:text-[0.9375rem]"
                  >
                    {isLast ? (
                      <>
                        <Icon name="spark" className="h-4 w-4" />
                        شروع تور پنل
                      </>
                    ) : (
                      <>
                        بعدی
                        <Icon name="chevron-left" className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>

                <p className="mt-3 text-center text-[0.625rem] leading-5 text-ink-500 lg:text-[0.6875rem]">
                  اگر الان وقت نداری، «رد کردن» را بزن؛ هر وقت خواستی از دکمه
                  «راهنمای پنل» در هدر تور را اجرا کن.
                </p>
              </div>
            </div>

            {/* Animated preview (left column in RTL) */}
            <div className="relative hidden overflow-hidden bg-navy md:block">
              <div aria-hidden="true" className="sarv-stars pointer-events-none absolute inset-0 opacity-[0.05]" />
              <Preview kind={slide.preview} userName={userName} card={card} />
              <p className="absolute bottom-5 start-6 text-[0.6875rem] font-medium text-navy-200">
                {ROLE_LABEL[role]} · کمپ مطالعاتی
              </p>
            </div>
          </div>

          {/* Mobile preview strip */}
          <div className="relative overflow-hidden bg-navy md:hidden">
            <div className="scale-[0.78]">
              <Preview kind={slide.preview} userName={userName} card={card} />
            </div>
          </div>
        </div>
      </div>
    </div>
    </Portal>
  );
}
