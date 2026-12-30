import {
  useEffect,
  useId,
  useState,
  type ReactNode,
} from "react";
import {
  bankLabel,
  cardBank,
  formatSheba,
  isSheba,
  normalizeCardNumber,
  normalizeSheba,
  toPersianDigits,
} from "~/shared/persian";
import { Button } from "~/components/ui/button";
import { cn } from "~/components/ui/cn";
import "./card-tilt.css";

/** Existing card face wrapped in the 3D tilt + glare hover effect. */
function TiltCardEffect({ children }: { children: ReactNode }) {
  return (
    <div className="sarv-tilt-stage">
      {Array.from({ length: 9 }, (_, index) => (
        <div
          key={index}
          aria-hidden
          className={`sarv-tilt-tracker sarv-tilt-tr-${index + 1}`}
        />
      ))}
      <div className="sarv-tilt-card">
        {children}
        <div aria-hidden className="sarv-tilt-glare" />
      </div>
    </div>
  );
}

/** Repeating CSS texture laid over the face. */
type Pattern = "rings" | "arc" | "diagonal" | "waves" | "orbs" | "grid" | "sparkle";
/** Drawn motif taken from the bank's real card (swoosh, clouds, swash…). */
type Art =
  | "mellat"
  | "clouds"
  | "map"
  | "chevron"
  | "lines"
  | "swirl"
  | "ribbons"
  | "band"
  | "wedge"
  | "corner";

export interface BankCardStyle {
  /** CSS background of the face. */
  background: string;
  /** Number and holder color. */
  ink: string;
  /** Bank name color. */
  accent: string;
  pattern?: Pattern;
  art?: Art;
  /** Soft shadow under the text, for faces with a busy picture behind it. */
  lift?: boolean;
}

const g = (from: string, via: string, to: string) =>
  `linear-gradient(135deg, ${from}, ${via} 55%, ${to})`;

/**
 * One face per bank, keyed by the name `cardBank()` returns. Each one follows
 * the bank's real card colors and motif, drawn with CSS and inline SVG.
 * Bank Melli uses its own uploaded artwork instead (see `BankMelliFace`).
 */
export const BANK_CARD_STYLES: Record<string, BankCardStyle> = {
  "ملت": { background: "linear-gradient(135deg, #efe1b0, #cfb67c 50%, #ebdaa6)", ink: "#1c1410", accent: "#c8102e", pattern: "sparkle", art: "mellat" },
  "تجارت": { background: "radial-gradient(120% 95% at 60% 40%, #4189d8, #1d5bb0 55%, #0e3a7d)", ink: "#ffffff", accent: "#ffffff" },
  "پاسارگاد": { background: "linear-gradient(135deg, #222, #0c0c0c 55%, #000)", ink: "#f3e2ad", accent: "#e2bf62", art: "wedge" },
  "شهر": { background: g("#e01b22", "#c9141b", "#a50f15"), ink: "#ffffff", accent: "#ffffff", art: "lines" },
  "رسالت": { background: "linear-gradient(170deg, #2f86d4, #86c0ec 42%, #eef6fd 72%)", ink: "#0e1b2c", accent: "#11508f", art: "clouds" },
  "رفاه کارگران": { background: "linear-gradient(180deg, #ffffff, #eceef3)", ink: "#111827", accent: "#1f4e9c", art: "ribbons" },
  "ایران زمین": { background: "linear-gradient(135deg, #faf8fc, #e8e1f1)", ink: "#24152f", accent: "#6b2c91", art: "swirl" },
  "توسعه تعاون": { background: "linear-gradient(180deg, #f6f9fc 0 26%, #e2eef6 26%, #a8cde4)", ink: "#0d2340", accent: "#1f5f9e", art: "band" },
  "توسعه صادرات": { background: "linear-gradient(135deg, #b3d64a, #9cc63a 55%, #86b22c)", ink: "#13260f", accent: "#0b4f33", art: "map" },
  "صنعت و معدن": { background: "linear-gradient(180deg, #fcfaf4 0 30%, #ead9b0 30%, #ccb27a)", ink: "#1f1a12", accent: "#8a6a2a", art: "chevron" },
  "خاورمیانه": { background: g("#1c1c1c", "#111", "#050505"), ink: "#ffffff", accent: "#ff7a00", art: "corner" },
  "صادرات": { background: g("#14246b", "#2643a3", "#0d184a"), ink: "#ffffff", accent: "#7cc8f2", pattern: "diagonal" },
  "سپه": { background: g("#f2a900", "#ffd043", "#e08e00"), ink: "#0d2557", accent: "#0d2557", pattern: "rings" },
  "سامان": { background: g("#0089c2", "#22b2e6", "#006f9f"), ink: "#ffffff", accent: "#ffffff", pattern: "waves" },
  "پارسیان": { background: g("#6f1230", "#a3203f", "#4f0c22"), ink: "#f3dfb1", accent: "#f3dfb1", pattern: "orbs" },
  "کشاورزی": { background: g("#00693a", "#109a50", "#004f2b"), ink: "#ffffff", accent: "#f4d03f", pattern: "waves" },
  "مسکن": { background: g("#e05a08", "#f7892c", "#bf4a04"), ink: "#ffffff", accent: "#ffffff", pattern: "arc" },
  "دی": { background: g("#00797a", "#00a7a2", "#005a5b"), ink: "#ffffff", accent: "#ffffff", pattern: "orbs" },
  "آینده": { background: g("#55201a", "#8a3424", "#3c1410"), ink: "#f7c873", accent: "#f7c873", pattern: "rings" },
  "اقتصاد نوین": { background: g("#4b1f7a", "#6d34a8", "#341456"), ink: "#ffffff", accent: "#e9c6ff", pattern: "diagonal" },
  "سینا": { background: g("#003f7f", "#0062b2", "#002c5a"), ink: "#ffffff", accent: "#9fd3ff", pattern: "grid" },
  "کارآفرین": { background: g("#0b6b5e", "#159c87", "#07483f"), ink: "#ffffff", accent: "#c9f2e8", pattern: "arc" },
  "پست بانک": { background: g("#087a3c", "#16a352", "#05592b"), ink: "#ffffff", accent: "#ffd200", pattern: "diagonal" },
  "سرمایه": { background: g("#3a2a6b", "#5a46a0", "#271b4d"), ink: "#ffffff", accent: "#d7cdff", pattern: "grid" },
  "قرض‌الحسنه مهر ایران": { background: g("#0b7b3e", "#22a05a", "#075a2d"), ink: "#ffffff", accent: "#ffffff", pattern: "rings" },
};

/** Neutral graphite face for unknown or not-yet-typed cards. */
export const DEFAULT_CARD_STYLE: BankCardStyle = {
  background: g("#1f2937", "#3b4453", "#111827"),
  ink: "#ffffff",
  accent: "#cbd5e1",
  pattern: "grid",
};

export function bankCardStyle(bank: string | null | undefined): BankCardStyle {
  return (bank && BANK_CARD_STYLES[bank]) || DEFAULT_CARD_STYLE;
}

/* Textures take the ink color through currentColor, so they suit light and dark faces alike. */
const tint = (pct: number) =>
  `color-mix(in oklab, currentColor ${pct}%, transparent)`;
const PATTERNS: Record<Pattern, string> = {
  rings: `repeating-radial-gradient(circle at 0% 100%, ${tint(9)} 0 1px, transparent 1px 16px)`,
  arc: `radial-gradient(circle at 0% 50%, transparent 44%, ${tint(12)} 44% 52%, transparent 52% 60%, ${tint(7)} 60% 64%, transparent 64%)`,
  diagonal: `repeating-linear-gradient(45deg, ${tint(7)} 0 2px, transparent 2px 13px)`,
  waves: `radial-gradient(120% 70% at 0% 110%, ${tint(16)}, transparent 60%), radial-gradient(80% 60% at 100% -10%, ${tint(10)}, transparent 60%)`,
  orbs: `radial-gradient(circle at 8% 88%, ${tint(16)} 0 22%, transparent 22.5%), radial-gradient(circle at 26% 105%, ${tint(10)} 0 26%, transparent 26.5%)`,
  grid: `linear-gradient(${tint(6)} 1px, transparent 1px) 0 0 / 18px 18px, linear-gradient(90deg, ${tint(6)} 1px, transparent 1px) 0 0 / 18px 18px`,
  sparkle: `radial-gradient(rgb(255 255 255 / 0.5) 0.6px, transparent 1px) 0 0 / 7px 7px, radial-gradient(rgb(120 90 30 / 0.25) 0.6px, transparent 1px) 3px 4px / 9px 9px`,
};

/** Motifs on a 856×540 canvas (the card in tenths of a millimetre). */
function CardArt({ art }: { art: Art }) {
  const id = useId();
  const svg = (children: ReactNode) => (
    <svg
      aria-hidden
      viewBox="0 0 856 540"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 -z-10 size-full"
    >
      {children}
    </svg>
  );
  switch (art) {
    case "mellat":
      return svg(
        <>
          <path d="M60 540C20 390 110 210 290 100 380 45 470 15 570 0h150C570 70 470 175 440 300c-24 100 6 180 56 240Z" fill="#c8102e" />
          <path d="M496 540c-50-60-80-140-56-240 16-64 46-118 86-162-24 96-20 250 76 402Z" fill="#8c0a1f" />
          <path d="M60 540C20 390 110 210 290 100" stroke="#fff" strokeOpacity=".25" strokeWidth="6" fill="none" />
        </>,
      );
    case "clouds":
      return svg(
        <>
          <defs>
            <filter id={`${id}b`}>
              <feGaussianBlur stdDeviation="14" />
            </filter>
          </defs>
          <g fill="#fff" filter={`url(#${id}b)`}>
            <ellipse cx="140" cy="150" rx="170" ry="48" opacity=".9" />
            <ellipse cx="330" cy="100" rx="120" ry="40" opacity=".7" />
            <ellipse cx="720" cy="230" rx="200" ry="60" opacity=".8" />
            <ellipse cx="260" cy="330" rx="260" ry="70" opacity=".9" />
            <ellipse cx="640" cy="440" rx="320" ry="90" />
          </g>
        </>,
      );
    case "map":
      return svg(
        <g fill="#f3e43a" opacity=".55">
          <path d="M90 110c60-30 150-20 190 20s10 90-40 110-60 70-110 50S40 220 50 170s0-40 40-60Z" />
          <path d="M230 300c40-10 80 20 75 70s-30 110-60 130-40-40-45-90-10-100 30-110Z" />
          <path d="M380 90c70-30 170-20 230 10s170 0 210 50-30 90-110 90-100 50-170 40-110-30-150-80-60-80-10-110Z" />
          <path d="M440 260c50-10 100 20 100 70s-40 100-80 110-60-50-60-100 0-75 40-80Z" />
          <path d="M700 330c40-10 90 10 100 50s-20 60-60 60-80-20-80-60 10-45 40-50Z" />
        </g>,
      );
    case "chevron":
      return svg(
        <path
          d="M250 560V230l180 170 180-170v330"
          stroke="#fff"
          strokeOpacity=".35"
          strokeWidth="70"
          fill="none"
          strokeLinejoin="round"
        />,
      );
    case "lines":
      return svg(
        <g stroke="#fff" strokeOpacity=".12" strokeWidth="2" fill="none">
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d={`M0 ${250 + i * 26}C200 ${190 + i * 26} 420 ${330 + i * 22} 856 ${200 + i * 30}`}
            />
          ))}
        </g>,
      );
    case "swirl":
      return svg(
        <>
          <path d="M0 90c210 40 300 260 150 450H0Z" fill="#6b2c91" opacity=".14" />
          <path d="M0 200c170 30 230 200 110 340H0Z" fill="#6b2c91" opacity=".18" />
          <path d="M0 540c280-90 560-60 856-150" stroke="#6b2c91" strokeOpacity=".3" strokeWidth="5" fill="none" />
        </>,
      );
    case "ribbons":
      return svg(
        <>
          <path d="M0 250l330-110v12L0 264Z" fill="#c8102e" />
          <path d="M0 272l330-110v8L0 282Z" fill="#1f4e9c" />
          <path d="M600 40h220v6H600Z" fill="#1f4e9c" opacity=".5" />
        </>,
      );
    case "band":
      return svg(<path d="M0 140h856v12H0Z" fill="#2f6fae" />);
    case "wedge":
      return svg(
        <>
          <path d="M0 300l70 40-70 40Z" fill="#c8102e" />
          <path d="M0 0h856v540" stroke="#e2bf62" strokeOpacity=".25" strokeWidth="3" fill="none" />
          <path d="M520 0C640 120 700 330 856 400V0Z" fill="#fff" opacity=".04" />
        </>,
      );
    case "corner":
      return svg(<path d="M0 0h150L0 150Z" fill="#ff7a00" />);
  }
}

/** Contact chip, silver like the ones on Shetab cards. */
function Chip() {
  const id = useId();
  return (
    <svg aria-hidden viewBox="0 0 48 36" className="w-[12cqw]">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c7d2e2" />
          <stop offset=".45" stopColor="#f5f8fc" />
          <stop offset="1" stopColor="#8e9fb6" />
        </linearGradient>
      </defs>
      <rect x=".5" y=".5" width="47" height="35" rx="6" fill={`url(#${id})`} stroke="#6b7c93" strokeOpacity=".5" />
      <path d="M16 1v34M32 1v34M1 12h15M1 24h15M32 12h15M32 24h15M16 18h16" stroke="#6b7c93" strokeOpacity=".55" fill="none" />
    </svg>
  );
}

/** «۶۰۳۷ ۹۹•• •••• ۴۴۵۵» keeps the BIN and the last four, like a receipt. */
function cardGroups(digits: string, masked: boolean): string[] {
  const padded = digits.padEnd(16, "•");
  const shown = masked
    ? padded.slice(0, 6) + "••••••" + padded.slice(12)
    : padded;
  return toPersianDigits(shown).match(/.{4}/g) ?? [];
}

/**
 * Bank Melli face built from the uploaded card artwork (white header with the
 * debit-card marks and emblem, Mount Damavand, two frosted bands). The artwork
 * is 1571×1001; the number and holder are overlaid at the reference positions:
 * four number groups across the upper band, holder right-aligned in the lower
 * band. CVV2 and expiry are intentionally not rendered.
 */
const MELLI_NUMBER_X = [275.5, 614, 958.5, 1307];
function BankMelliFace({
  digits,
  holder,
  sheba,
  masked,
}: {
  digits: string;
  holder?: string;
  sheba?: string;
  masked: boolean;
}) {
  // React ids can contain punctuation (`:r0:`, `«r0»`) that breaks CSS url(#…).
  const clipId = `bank-melli-name-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // Reveal the face only once its artwork is decoded so the overlay never
  // flashes on top of an empty card.
  const [ready, setReady] = useState(false);
  const padded = digits.padEnd(16, "•");
  const shown = masked
    ? padded.slice(0, 6) + "••••••" + padded.slice(12)
    : padded;
  const groups = shown.match(/.{4}/g) ?? [];
  const shebaText = isSheba(sheba ?? "") ? formatSheba(sheba ?? "") : "";

  return (
    <>
      <img
        ref={(el) => {
          if (el?.complete && el.naturalWidth > 0) setReady(true);
        }}
        src="/brand/bank-melli-card.webp"
        alt=""
        aria-hidden
        draggable={false}
        onLoad={() => setReady(true)}
        className={cn(
          "absolute inset-0 size-full object-cover",
          ready ? "opacity-100" : "opacity-0",
        )}
      />
      {ready ? (
      <svg
        aria-hidden
        viewBox="0 0 1571 1001"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
      >
        <defs>
          <clipPath id={clipId}>
            <rect x="90" y="838" width="1410" height="86" />
          </clipPath>
        </defs>
        <g fill="#050505" fontWeight="700" textAnchor="middle">
          {groups.map((group, i) => (
            <text key={i} x={MELLI_NUMBER_X[i]} y="694" fontSize="140">
              {group}
            </text>
          ))}
        </g>
        {shebaText ? (
          <text
            x="126"
            y="780"
            textAnchor="start"
            fontSize="46"
            fontWeight="600"
            fill="#161616"
            letterSpacing="1"
            style={{ direction: "ltr" }}
          >
            {shebaText}
          </text>
        ) : null}
        {holder ? (
          <text
            x="1456"
            y="888"
            textAnchor="start"
            fontSize="56"
            fontWeight="700"
            fill="#161616"
            clipPath={`url(#${clipId})`}
          >
            {holder}
          </text>
        ) : null}
      </svg>
      ) : null}
    </>
  );
}

export interface BankCardProps {
  /** Card number, Persian or Latin digits, spaces allowed. The bank is read from the first six digits. */
  number: string;
  /** Name printed on the card. */
  holder?: string;
  /** Sheba (IBAN) printed under the card number when it is complete. */
  sheba?: string;
  /** Force a bank by name («ملت», «سامان», …) instead of detecting it. */
  bank?: string;
  /** Hide the middle six digits. */
  masked?: boolean;
  className?: string;
}

/**
 * A bank card face in the look of each Iranian bank's real card. Sizes itself
 * to its container (ID-1 ratio), and every label scales with the card width.
 */
export function BankCard({
  number,
  holder,
  sheba,
  bank,
  masked = false,
  className,
}: BankCardProps) {
  const digits = normalizeCardNumber(number);
  const name = bank ?? cardBank(digits);
  const isMelli = name === "ملی";
  const look = bankCardStyle(name);
  const shebaText = isSheba(sheba ?? "") ? formatSheba(sheba ?? "") : "";

  return (
    <div
      dir="rtl"
      role="img"
      aria-label={`${name ? bankLabel(name) : "کارت بانکی"}، شماره‌ی ${toPersianDigits(digits)}${shebaText ? `، شبا ${shebaText}` : ""}${holder ? `، به نام ${holder}` : ""}`}
      className={cn(
        "@container relative isolate w-full select-none overflow-hidden rounded-[3.7%/5.9%] shadow-lg",
        isMelli ? "aspect-[1571/1001]" : "aspect-[1.586/1]",
        className,
      )}
      style={
        isMelli ? undefined : { background: look.background, color: look.ink }
      }
    >
      {isMelli ? (
        <BankMelliFace
          digits={digits}
          holder={holder}
          sheba={sheba}
          masked={masked}
        />
      ) : (
        <>
          {look.pattern ? (
            <div
              aria-hidden
              className="absolute inset-0 -z-10"
              style={{ background: PATTERNS[look.pattern] }}
            />
          ) : null}
          {look.art ? <CardArt art={look.art} /> : null}
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[linear-gradient(115deg,transparent_35%,rgb(255_255_255/0.16)_48%,transparent_60%)]"
          />

          <div
            aria-hidden
            className="absolute inset-0 flex flex-col px-[7cqw] pb-[6cqw] pt-[6.5cqw]"
            style={
              look.lift
                ? { textShadow: "0 1px 3px rgb(0 0 0 / 0.45)" }
                : undefined
            }
          >
            <div
              className="flex items-center gap-[2cqw] self-start text-[5.6cqw] font-bold leading-none"
              style={{ color: look.accent, textShadow: "none" }}
            >
              {name ? bankLabel(name) : "کارت بانکی"}
            </div>

            <div className="mt-[5cqw] self-end">
              <Chip />
            </div>

            <div className="mt-auto space-y-[2.2cqw]">
              <div
                dir="ltr"
                className="flex justify-between text-[7.2cqw] font-bold leading-none tabular-nums"
              >
                {cardGroups(digits, masked).map((part, i) => (
                  <span key={i}>{part}</span>
                ))}
              </div>
              {shebaText ? (
                <div
                  dir="ltr"
                  className="truncate text-left text-[3.1cqw] font-semibold leading-none tracking-wide opacity-90"
                >
                  {shebaText}
                </div>
              ) : null}
              <div className="flex items-end justify-between gap-[3cqw] text-[3.8cqw] leading-tight">
                <span className="min-w-0 truncate font-bold">
                  {holder || " "}
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export interface CardToCardProps {
  /** Payee card number; the bank is detected from its first six digits. */
  number: string;
  /** Name printed on the card. */
  holder?: string;
  /** Sheba (IBAN) printed under the card number when it is complete. */
  sheba?: string;
  /** Force a bank by name instead of detecting it. */
  bank?: string;
  /** Called after the card number is copied. */
  onCopy?: (value: string) => void;
  className?: string;
}

/**
 * «کارت به کارت»: the payee's card in its bank colors with one-tap copy for
 * the number. Copies Latin digits, which every bank app accepts.
 */
export function CardToCard({
  number,
  holder,
  sheba,
  bank,
  onCopy,
  className,
}: CardToCardProps) {
  const [copied, setCopied] = useState<"card" | "sheba" | null>(null);
  const digits = normalizeCardNumber(number);
  const shebaText = isSheba(sheba ?? "") ? formatSheba(sheba ?? "") : "";

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(null), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copyCard() {
    if (digits.length !== 16) return;
    try {
      await navigator.clipboard.writeText(digits);
      setCopied("card");
      onCopy?.(digits);
    } catch {
      // Clipboard can be blocked (insecure origin, iframe policy); the numbers stay selectable.
    }
  }

  async function copySheba() {
    if (!shebaText) return;
    try {
      await navigator.clipboard.writeText(normalizeSheba(sheba ?? ""));
      setCopied("sheba");
    } catch {
      // Clipboard can be blocked (insecure origin, iframe policy); the numbers stay selectable.
    }
  }

  return (
    <div
      dir="rtl"
      className={cn(
        "w-full max-w-sm space-y-4 rounded-2xl border border-ink-200 bg-card p-4 text-card-foreground shadow-card",
        className,
      )}
    >
      <TiltCardEffect>
        <BankCard number={digits} sheba={sheba} holder={holder} bank={bank} />
      </TiltCardEffect>

      <div className={cn("grid gap-2", shebaText && "grid-cols-2")}>
        <Button
          type="button"
          variant="primary"
          className="w-full min-w-0 px-2.5"
          onClick={() => void copyCard()}
          disabled={digits.length !== 16}
          icon={copied === "card" ? "check" : "clipboard"}
          aria-label="کپی شماره‌ی کارت"
        >
          {copied === "card" ? "کپی شد" : "کپی شماره کارت"}
        </Button>
        {shebaText ? (
          <Button
            type="button"
            variant="secondary"
            className="w-full min-w-0 px-2.5"
            onClick={() => void copySheba()}
            icon={copied === "sheba" ? "check" : "clipboard"}
            aria-label="کپی شماره‌ی شبا"
          >
            {copied === "sheba" ? "کپی شد" : "کپی شماره شبا"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
