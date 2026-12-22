import { QRCodeSVG } from "qrcode.react";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { BrandMark, BrandTile } from "./brand-mark";
import { Barcode } from "./barcode";
import { cn } from "./ui";
import { DEFAULT_ORG_NAME } from "~/shared/constants";

export type MembershipCardData = {
  firstName: string;
  lastName: string;
  nationalId: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  membershipStart: string | null;
  membershipEnd: string | null;
  token: string;
};

/**
 * Human-readable card code printed under the barcode. It is the random card
 * token itself (grouped in fours), never a seat-based serial, so the code on
 * the card cannot be guessed and is exactly what opens `/pass/<token>`.
 */
function cardCode(token: string): string {
  return token.replace(/(.{4})(?=.)/g, "$1 ");
}

/**
 * Printable SARV membership card.
 *
 * Landscape ivory plate (448 × 284 design units, scaled to its container with
 * container-query units) modelled on the official card mockup: navy title pill
 * between the issuing-body mark and the vertical SARV lockup, the holder's name
 * in display weight, the record rows separated by cypress bars, and a bottom
 * band carrying the QR pass, the Code128 barcode and — anchored in the
 * bottom-right corner — the seat number badge.
 *
 * The card is a physical brand surface, so it keeps the same palette in light
 * and dark themes. When printed, `print-bw` turns it into a crisp black & white
 * card while preserving the layout and the outlined seat badge.
 */
export function MembershipCard({
  student,
  passUrl,
  className,
  blurName = false,
  orgName = DEFAULT_ORG_NAME,
  orgLogo = null,
}: {
  student: MembershipCardData;
  passUrl: string;
  className?: string;
  /** Demo/preview cards blur the holder's name. */
  blurName?: boolean;
  /** Issuing organisation printed in the card's left corner. */
  orgName?: string;
  /** Uploaded organisation logo (data URL); the star mark is the fallback. */
  orgLogo?: string | null;
}) {
  const validityEnd = student.membershipEnd
    ? formatJalali(student.membershipEnd, "numeric")
    : "—";
  const fullName = `${student.firstName} ${student.lastName}`.trim();
  const nationalId = student.nationalId
    ? toPersianDigits(student.nationalId)
    : "—";
  const grade = student.grade?.trim() || "—";
  const school = student.school?.trim() || "—";

  const serial = cardCode(student.token);

  return (
    <div className={cn("sarv-card-frame", className)}>
      <div className="sarv-card print-bw" dir="rtl">
        {/* ── Decorative plate: diagonal tint, pale SARV logo, corners ──── */}
        <div aria-hidden="true" className="sarv-card__decor">
          <span className="sarv-card__shade" />
          <BrandTile className="sarv-card__watermark" />
          <span className="sarv-card__corner sarv-card__corner--tl" />
          <span className="sarv-card__corner sarv-card__corner--br" />
        </div>

        {/* ── Top-right: official SARV logo (logo.svg) + wordmark ───────── */}
        <div className="sarv-card__brand">
          <BrandTile className="sarv-card__brand-logo" />
          <span className="sarv-card__brand-fa">سرو</span>
          <span className="sarv-card__brand-en" dir="ltr">
            SARV
          </span>
        </div>

        {/* ── Top-left: issuing-body mark + organisation name ───────────── */}
        <div className="sarv-card__issuer">
          {orgLogo ? (
            <img
              src={orgLogo}
              alt=""
              className="sarv-card__issuer-mark sarv-card__issuer-logo"
            />
          ) : (
            <BrandMark className="sarv-card__issuer-mark" />
          )}
          <span className="sarv-card__issuer-name" title={orgName}>
            {orgName}
          </span>
        </div>

        {/* ── Title pill with hairline rules to both marks ──────────────── */}
        <div className="sarv-card__title" dir="ltr">
          <span
            aria-hidden="true"
            className="sarv-card__rule sarv-card__rule--left"
          />
          <span className="sarv-card__pill">کارت عضویت</span>
          <span
            aria-hidden="true"
            className="sarv-card__rule sarv-card__rule--right"
          />
        </div>

        <p
          className={cn("sarv-card__name", blurName && "select-none blur-[5px]")}
          title={blurName ? undefined : fullName}
        >
          {fullName}
        </p>

        {/* ── Record rows: identity, then membership details ────────────── */}
        <div className="sarv-card__fields">
          <div className="sarv-card__row">
            <span className="sarv-card__label">نام</span>
            <span aria-hidden="true" className="sarv-card__bar" />
            <span
              className={cn("sarv-card__value", blurName && "select-none blur-[5px]")}
              title={blurName ? undefined : student.firstName}
            >
              {student.firstName}
            </span>
          </div>
          <div className="sarv-card__row">
            <span className="sarv-card__label">نام خانوادگی</span>
            <span aria-hidden="true" className="sarv-card__bar" />
            <span
              className={cn("sarv-card__value", blurName && "select-none blur-[5px]")}
              title={blurName ? undefined : student.lastName}
            >
              {student.lastName}
            </span>
          </div>
          <div className="sarv-card__row">
            <span className="sarv-card__label">کد ملی</span>
            <span aria-hidden="true" className="sarv-card__bar" />
            <span className="sarv-card__value sarv-card__value--ltr">
              {nationalId}
            </span>
          </div>

          <div aria-hidden="true" className="sarv-card__divider" />

          <div className="sarv-card__row">
            <span className="sarv-card__label">تاریخ پایان عضویت</span>
            <span aria-hidden="true" className="sarv-card__bar" />
            <span className="sarv-card__value" title={validityEnd}>
              {validityEnd}
            </span>
          </div>
          <div className="sarv-card__row">
            <span className="sarv-card__label">پایه</span>
            <span aria-hidden="true" className="sarv-card__bar" />
            <span className="sarv-card__value" title={grade}>
              {grade}
            </span>
          </div>
          <div className="sarv-card__row sarv-card__row--wrap">
            <span className="sarv-card__label">مدرسه</span>
            <span aria-hidden="true" className="sarv-card__bar" />
            <span
              className="sarv-card__value sarv-card__value--wrap"
              title={school}
            >
              {school}
            </span>
          </div>
        </div>

        {/* ── Bottom band: seat badge (bottom-right) + barcode ──────────── */}
        <div className="sarv-card__band">
          <div
            className="sarv-card__seat"
            aria-label={`شماره صندلی ${toPersianDigits(student.seatNo)}`}
          >
            <span className="sarv-card__seat-label">صندلی</span>
            <span className="sarv-card__seat-num">
              {toPersianDigits(student.seatNo)}
            </span>
          </div>
          <div className="sarv-card__code">
            <Barcode
              value={student.token}
              height={24}
              width={0.667}
              className="sarv-card__barcode"
            />
            <span className="sarv-card__serial" dir="ltr">
              {serial}
            </span>
          </div>
        </div>

        {/* ── Bottom-left: QR pass, rising slightly above the band ──────── */}
        <div className="sarv-card__qr">
          <div className="sarv-card__qr-box">
            <QRCodeSVG
              value={passUrl}
              size={80}
              level="M"
              marginSize={0}
              bgColor="#ffffff"
              fgColor="#0b2d5b"
              title="کیوآر کد ثبت حضور"
            />
          </div>
          <span className="sarv-card__qr-caption" dir="ltr">
            QR Code
          </span>
        </div>
      </div>
    </div>
  );
}
