import { useCallback, useEffect, useRef, useState } from "react";
import { ACTION_LABELS, nextActionLabel } from "~/shared/attendance";
import { formatJalali } from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import type { AttendanceState, PunchAction } from "~/shared/types";
import { StatusBadge, TodayTimeline } from "~/components/attendance";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  Spinner,
  cn,
} from "~/components/ui";
import { Icon } from "~/components/icons";

/**
 * Web card scanner for the admin panel. It talks to the same
 * `POST /api/admin/scan` endpoint as the Android scanner, so the member rules
 * (punch order, membership expiry, approval state) are enforced in one place.
 *
 * Decoding: the browser's native BarcodeDetector (QR + Code128) when present,
 * plus @zxing/browser loaded lazily from the same origin as a fallback. Linear
 * barcodes are decoded at the camera's full resolution with TRY_HARDER and
 * small-angle rotation passes, because downscaled/tilted Code128 frames are
 * much harder to read than QR codes. Manual token entry is always available
 * and stays the fallback when the camera is blocked (HTTP, denied permission,
 * unsupported browser).
 */

type ScanStudent = {
  id: string;
  firstName: string;
  lastName: string;
  nationalId: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  membershipStart: string | null;
  membershipEnd: string | null;
  cardToken: string;
};

type ScanResponse = {
  ok: boolean;
  error?: string;
  student?: ScanStudent;
  state?: AttendanceState;
  date?: string;
  timeZone?: string;
  nextAction?: PunchAction | null;
  nextLabel?: string | null;
  pendingLabel?: string | null;
  already?: boolean;
  message?: string;
};

type ResolvedCard = {
  student: ScanStudent;
  state: AttendanceState;
  date: string;
  timeZone: string;
  justPunched: { message: string; already: boolean } | null;
};

type CameraState = "idle" | "starting" | "live" | "error";

type ScannerFeedbackState = {
  id: number;
  tone: "success" | "info" | "error";
  title?: string;
  text: string;
};

type BarcodeDetectorLike = {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
};

type BarcodeDetectorCtor = {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

type ZxingReaderLike = {
  decodeFromCanvas(canvas: HTMLCanvasElement): { getText(): string };
};

const SCAN_COOLDOWN_MS = 2500;

function cameraErrorMessage(error: unknown): string {
  const name =
    typeof error === "object" && error && "name" in error
      ? String((error as { name: unknown }).name)
      : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "دسترسی دوربین داده نشد. در تنظیمات مرورگر اجازه دهید یا کد کارت را دستی وارد کنید.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "دوربینی روی این دستگاه پیدا نشد. کد کارت را دستی وارد کنید.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "دوربین در اختیار برنامه یا زبانهٔ دیگری است. آن را ببندید و دوباره تلاش کنید.";
  }
  if (name === "SecurityError") {
    return "دوربین فقط روی اتصال امن (HTTPS) در دسترس است.";
  }
  return "روشن کردن دوربین ممکن نشد. دوباره تلاش کنید یا کد کارت را دستی وارد کنید.";
}

async function scanRequest(
  body: Record<string, unknown>,
): Promise<ScanResponse | null> {
  const response = await fetch("/api/admin/scan", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  let data: ScanResponse | null = null;
  try {
    data = (await response.json()) as ScanResponse;
  } catch {
    data = null;
  }
  if (!data) {
    return {
      ok: false,
      error:
        response.status === 401
          ? "نشست شما منقضی شده است. دوباره وارد شوید."
          : `پاسخ نامعتبر از سرور (کد ${toPersianDigits(response.status)}).`,
    };
  }
  return data;
}

/** Below Tailwind's lg breakpoint the scan result opens as a popup. */
function useIsMobileScanner(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const update = () => setMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return mobile;
}

function ScanResultInfo({
  view,
  timeZone,
  showStatus = false,
}: {
  view: ResolvedCard;
  timeZone: string;
  showStatus?: boolean;
}) {
  const state = view.state;
  // The scanner is definitive: a pending self-punch is approved by scanning,
  // so the pending action is the action on offer (the API returns it as the
  // top-level nextAction; state.nextAction stays null while pending).
  const nextAction = state.nextAction ?? state.pendingAction;
  return (
    <>
      {view.justPunched ? (
        <Alert
          tone={view.justPunched.already ? "info" : "success"}
          title={view.justPunched.already ? "قبلاً ثبت شده بود" : "ثبت شد"}
        >
          {view.justPunched.message}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink-900">
            {view.student.grade ?? "—"}
            {view.student.school ? (
              <span className="text-[0.6875rem] font-medium text-ink-500">
                • {view.student.school}
              </span>
            ) : null}
          </p>
          <p className="text-[0.6875rem] text-ink-500">
            کد ملی:{" "}
            <span className="font-semibold text-ink-700 tabular">
              {toPersianDigits(view.student.nationalId)}
            </span>
          </p>
          {view.student.membershipEnd ? (
            <p className="text-[0.6875rem] text-ink-500">
              اعتبار عضویت تا {formatJalali(view.student.membershipEnd)}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {showStatus ? <StatusBadge state={state} /> : null}
          <Badge tone="brand">
            صندلی {toPersianDigits(view.student.seatNo)}
          </Badge>
        </div>
      </div>

      <div className="rounded-xl border border-ink-200 bg-ink-50/60 p-3">
        <p className="mb-2 text-[0.6875rem] font-bold text-ink-700">
          وضعیت حضور امروز
        </p>
        <TodayTimeline state={state} timeZone={view.timeZone || timeZone} />
      </div>

      {state.pendingAction && !view.justPunched ? (
        <Alert tone="warning">
          ثبت {ACTION_LABELS[state.pendingAction]} این عضو در انتظار تأیید مدیر
          است؛ با دکمهٔ زیر همان ثبت با ساعت خودش تأیید می‌شود.
        </Alert>
      ) : null}

      {nextAction ? (
        <p className="text-xs font-semibold text-ink-700">
          مرحلهٔ بعدی این عضو: {nextActionLabel(nextAction)}
        </p>
      ) : !state.pendingAction ? (
        <p className="text-xs font-semibold text-ink-600">
          {state.completed
            ? "حضور امروز این عضو تکمیل شده است."
            : "برای امروز اقدام دیگری برای این عضو وجود ندارد."}
        </p>
      ) : null}
    </>
  );
}

function ScanResultActions({
  view,
  busy,
  onPunch,
  onNext,
  className,
}: {
  view: ResolvedCard;
  busy: boolean;
  onPunch: (action: PunchAction) => Promise<void>;
  onNext: () => void;
  className?: string;
}) {
  const pendingAction = view.state.pendingAction;
  const nextAction = view.state.nextAction ?? pendingAction;
  return (
    <div className={cn("flex flex-col gap-2 sm:flex-row", className)}>
      {nextAction ? (
        <Button
          type="button"
          size="lg"
          className="flex-1"
          icon={nextAction.startsWith("entry") ? "login" : "logout"}
          variant={nextAction.startsWith("entry") ? "success" : "primary"}
          loading={busy}
          disabled={busy}
          onClick={() => void onPunch(nextAction)}
        >
          {pendingAction
            ? `تأیید و ثبت ${ACTION_LABELS[nextAction]}`
            : `ثبت ${ACTION_LABELS[nextAction]}`}
        </Button>
      ) : null}
      <Button
        type="button"
        size="lg"
        variant={nextAction ? "outline" : "primary"}
        className="flex-1"
        icon="qr"
        disabled={busy}
        onClick={onNext}
      >
        کارت بعدی
      </Button>
    </div>
  );
}

export function CardScanner({ timeZone }: { timeZone: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const lastScanRef = useRef<{ token: string; at: number }>({ token: "", at: 0 });
  const mountedRef = useRef(true);
  const feedbackSeqRef = useRef(0);

  const [cameraState, setCameraState] = useState<CameraState>("idle");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<ScannerFeedbackState | null>(null);
  const [view, setView] = useState<ResolvedCard | null>(null);
  const isMobile = useIsMobileScanner();

  const showFeedback = useCallback(
    (
      tone: ScannerFeedbackState["tone"],
      title: string | undefined,
      text: string,
    ) => {
      feedbackSeqRef.current += 1;
      setFeedback({ id: feedbackSeqRef.current, tone, title, text });
    },
    [],
  );

  // Floating feedback behaves like a toast: errors stay long enough to read,
  // confirmations fade after a few seconds. Hovering pauses the dismissal.
  const [feedbackPaused, setFeedbackPaused] = useState(false);
  useEffect(() => {
    if (!feedback || feedbackPaused) return;
    const ms = feedback.tone === "error" ? 7000 : 4500;
    const timer = window.setTimeout(() => {
      setFeedback((current) => (current?.id === feedback.id ? null : current));
    }, ms);
    return () => window.clearTimeout(timer);
  }, [feedback, feedbackPaused]);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    stream?.getTracks().forEach((track) => track.stop());
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // ignore
      }
      video.srcObject = null;
    }
  }, []);

  // Release the camera when the page unmounts or goes to the background; a
  // hidden tab must not keep the webcam light on.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopStream();
    };
  }, [stopStream]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stopStream();
        setCameraState("idle");
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [stopStream]);

  const startCamera = useCallback(async () => {
    if (cameraState === "starting" || cameraState === "live") return;
    setCameraError(null);
    setFeedback(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setCameraError(
        "این مرورگر به دوربین دسترسی ندارد (یا صفحه روی HTTPS باز نشده است). کد کارت را دستی وارد کنید.",
      );
      return;
    }
    setCameraState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setCameraState("idle");
        return;
      }
      // Ask for continuous autofocus when the camera supports it; linear
      // barcodes are printed with very thin bars and need a sharp frame.
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack?.getCapabilities) {
        try {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
            focusMode?: string[];
          };
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes("continuous")) {
            await videoTrack.applyConstraints({
              advanced: [
                { focusMode: "continuous" } as unknown as MediaTrackConstraintSet,
              ],
            });
          }
        } catch {
          // Continuous focus is a bonus, not a requirement.
        }
      }
      video.srcObject = stream;
      await video.play();
      if (!mountedRef.current) return;
      setCameraState("live");
    } catch (err) {
      stopStream();
      if (!mountedRef.current) return;
      setCameraState("error");
      setCameraError(cameraErrorMessage(err));
    }
  }, [cameraState, stopStream]);

  const stopCamera = useCallback(() => {
    stopStream();
    setCameraState("idle");
    setCameraError(null);
  }, [stopStream]);

  const resolveToken = useCallback(async (
    raw: string,
    source: "camera" | "manual" = "manual",
  ) => {
    const token = raw.trim();
    if (!token) {
      showFeedback("error", "کد کارت را وارد کنید", "کد کارت یا لینک قبلی را وارد کنید.");
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      const data = await scanRequest({ op: "resolve", token });
      if (!mountedRef.current) return;
      if (
        !data ||
        !data.ok ||
        !data.student ||
        !data.state ||
        !data.date ||
        !data.timeZone
      ) {
        const message = data?.error ?? "کارت خوانده نشد یا نامعتبر است.";
        showFeedback("error", "بارکد مشکل دارد", message);
        return;
      }
      setView({
        student: data.student,
        state: data.state,
        date: data.date,
        timeZone: data.timeZone,
        justPunched: null,
      });
      const person = `${data.student.firstName} ${data.student.lastName}`;
      showFeedback(
        "success",
        source === "camera" ? "بارکد کارت اسکن شد" : "کارت شناسایی شد",
        source === "camera"
          ? `${person} شناسایی شد.`
          : `${person} — کد کارت معتبر است.`,
      );
    } catch {
      if (mountedRef.current) {
        const message =
          "ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی و دوباره تلاش کنید.";
        showFeedback(
          "error",
          source === "camera" ? "بررسی بارکد ممکن نشد" : "بررسی کارت ممکن نشد",
          message,
        );
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  }, [showFeedback]);

  const punch = useCallback(
    async (action: PunchAction) => {
      if (!view || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setFeedback(null);
      try {
        const data = await scanRequest({
          op: "punch",
          token: view.student.cardToken,
          action,
        });
        if (!mountedRef.current) return;
        if (!data || !data.ok) {
          showFeedback(
            "error",
            "ثبت حضور انجام نشد",
            data?.error ?? "ثبت حضور انجام نشد. دوباره تلاش کنید.",
          );
          return;
        }
        const nextState = data.state ?? view.state;
        setView({
          ...view,
          state: nextState,
          justPunched: {
            message: data.message ?? `${ACTION_LABELS[action]} ثبت شد.`,
            already: Boolean(data.already),
          },
        });
      } catch {
        if (mountedRef.current) {
          showFeedback(
            "error",
            "ارتباط با سرور برقرار نشد",
            "ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی و دوباره تلاش کنید.",
          );
        }
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusy(false);
      }
    },
    [view, showFeedback],
  );

  const nextPerson = useCallback(() => {
    setFeedback(null);
    setView((current) => {
      if (current?.justPunched) {
        showFeedback(
          current.justPunched.already ? "info" : "success",
          undefined,
          `${current.student.firstName} ${current.student.lastName} — ${current.justPunched.message}`,
        );
      }
      return null;
    });
    window.requestAnimationFrame(() => {
      if (cameraState !== "live") {
        manualInputRef.current?.focus({ preventScroll: true });
      }
    });
  }, [cameraState, showFeedback]);

  // Decode frames while the camera is live and no card result is on screen.
  useEffect(() => {
    if (cameraState !== "live" || view || busy) return;
    let cancelled = false;
    let timer: number | undefined;
    let nativeDetector: BarcodeDetectorLike | null = null;
    let zxingReader: ZxingReaderLike | null = null;
    let zxingFailed = false;
    let canvas: HTMLCanvasElement | null = null;
    let cropCanvas: HTMLCanvasElement | null = null;
    let rotatedCanvas: HTMLCanvasElement | null = null;
    let frameIndex = 0;

    async function setupNative(): Promise<void> {
      const Native = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
      ).BarcodeDetector;
      if (!Native) return;
      try {
        const supported = Native.getSupportedFormats
          ? await Native.getSupportedFormats()
          : ["qr_code", "code_128", "code_39"];
        const wanted = ["qr_code", "code_128", "code_39"].filter((format) =>
          supported.includes(format),
        );
        if (wanted.length > 0) {
          nativeDetector = new Native({ formats: wanted });
        }
      } catch {
        nativeDetector = null;
      }
    }

    async function loadZxing(): Promise<void> {
      if (zxingReader || zxingFailed) return;
      try {
        const [browserMod, libraryMod] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        const hints = new Map<unknown, unknown>();
        hints.set(libraryMod.DecodeHintType.TRY_HARDER, true);
        hints.set(libraryMod.DecodeHintType.POSSIBLE_FORMATS, [
          libraryMod.BarcodeFormat.CODE_128,
          libraryMod.BarcodeFormat.CODE_39,
          libraryMod.BarcodeFormat.QR_CODE,
        ]);
        const Reader = browserMod.BrowserMultiFormatReader as unknown as new (
          hints: Map<unknown, unknown>,
        ) => ZxingReaderLike;
        zxingReader = new Reader(hints);
      } catch {
        zxingFailed = true;
        // Without a native detector the scanner has no decoder left.
        if (!nativeDetector) throw new Error("barcode decoder unavailable");
      }
    }

    function prepareCanvas(video: HTMLVideoElement): HTMLCanvasElement | null {
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) return null;
      // Keep the full camera resolution (capped at 1920) instead of shrinking:
      // a Code128 card barcode has ~134 narrow modules and loses the thin bars
      // when downscaled.
      const scale = Math.min(1, 1920 / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      if (!canvas) canvas = document.createElement("canvas");
      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(video, 0, 0, targetW, targetH);
      return canvas;
    }

    /**
     * Crop the viewfinder centre (12% inset like the on-screen frame), scale it
     * up to ~1600px so thin 1D bars span enough pixels, and optionally boost
     * contrast. This is what makes small/blurry Code128 cards readable.
     */
    function prepareCrop(
      source: HTMLCanvasElement,
      contrast = false,
    ): HTMLCanvasElement | null {
      const inset = 0.12;
      const sx = Math.round(source.width * inset);
      const sy = Math.round(source.height * inset);
      const sw = Math.max(1, source.width - sx * 2);
      const sh = Math.max(1, source.height - sy * 2);
      const scale = Math.min(1.75, Math.max(1, 1600 / Math.max(sw, sh)));
      const outW = Math.max(1, Math.round(sw * scale));
      const outH = Math.max(1, Math.round(sh * scale));
      if (!cropCanvas) cropCanvas = document.createElement("canvas");
      if (cropCanvas.width !== outW) cropCanvas.width = outW;
      if (cropCanvas.height !== outH) cropCanvas.height = outH;
      const context = cropCanvas.getContext("2d", { willReadFrequently: true });
      if (!context) return null;
      context.imageSmoothingEnabled = true;
      if (contrast) {
        try {
          context.filter = "contrast(1.4) grayscale(1)";
        } catch {
          // Canvas filters are optional.
        }
      }
      context.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);
      context.filter = "none";
      return cropCanvas;
    }

    function decodeCanvas(
      reader: ZxingReaderLike,
      source: HTMLCanvasElement,
    ): string | null {
      try {
        return reader.decodeFromCanvas(source).getText().trim() || null;
      } catch {
        // NotFoundException on frames without a readable code is expected.
        return null;
      }
    }

    function rotatedCopy(
      source: HTMLCanvasElement,
      degrees: number,
    ): HTMLCanvasElement | null {
      if (!rotatedCanvas) rotatedCanvas = document.createElement("canvas");
      const quarterTurn = Math.abs(degrees) === 90;
      const outW = quarterTurn ? source.height : source.width;
      const outH = quarterTurn ? source.width : source.height;
      if (rotatedCanvas.width !== outW) rotatedCanvas.width = outW;
      if (rotatedCanvas.height !== outH) rotatedCanvas.height = outH;
      const context = rotatedCanvas.getContext("2d", { willReadFrequently: true });
      if (!context) return null;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, outW, outH);
      context.translate(outW / 2, outH / 2);
      context.rotate((degrees * Math.PI) / 180);
      context.drawImage(source, -source.width / 2, -source.height / 2);
      context.setTransform(1, 0, 0, 1, 0, 0);
      return rotatedCanvas;
    }

    async function decodeFrame(video: HTMLVideoElement): Promise<string | null> {
      if (nativeDetector) {
        try {
          const codes = await nativeDetector.detect(video);
          const raw = codes[0]?.rawValue?.trim();
          if (raw) return raw;
        } catch {
          // Native detection failed on this frame; fall through to ZXing.
        }
      }
      if (zxingFailed) return null;
      try {
        await loadZxing();
      } catch {
        if (!cancelled) {
          const message =
            "خواندن بارکد در این مرورگر ممکن نشد. کد کارت را دستی وارد کنید.";
          showFeedback("error", "خواندن بارکد ممکن نشد", message);
          stopStream();
          setCameraState("idle");
        }
        return null;
      }
      if (!zxingReader) return null;
      const frame = prepareCanvas(video);
      if (!frame) return null;
      const direct = decodeCanvas(zxingReader, frame);
      if (direct) return direct;

      // Rotate/zoom passes are spread across frames so the scan loop stays
      // responsive: centre crop, tilted crop, contrast crop, tilted full frame,
      // and a quarter turn for sideways cards.
      const variant = frameIndex % 8;
      let source: HTMLCanvasElement | null = null;
      let angle = 0;
      if (variant === 0) {
        source = prepareCrop(frame);
      } else if (variant === 1) {
        source = prepareCrop(frame);
        angle = -10;
      } else if (variant === 2) {
        source = prepareCrop(frame);
        angle = 10;
      } else if (variant === 3) {
        source = prepareCrop(frame, true);
      } else if (variant === 4) {
        source = frame;
        angle = -10;
      } else if (variant === 5) {
        source = frame;
        angle = 10;
      } else if (variant === 6) {
        source = prepareCrop(frame);
        angle = 90;
      } else {
        source = prepareCrop(frame, true);
        angle = -10;
      }
      if (!source) return null;
      const candidate = angle ? rotatedCopy(source, angle) : source;
      return candidate ? decodeCanvas(zxingReader, candidate) : null;
    }

    async function tick(): Promise<void> {
      if (cancelled) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2) {
        try {
          const raw = await decodeFrame(video);
          if (raw && !cancelled && !busyRef.current) {
            const now = performance.now();
            const last = lastScanRef.current;
            if (last.token !== raw || now - last.at >= SCAN_COOLDOWN_MS) {
              lastScanRef.current = { token: raw, at: now };
              void resolveToken(raw, "camera");
              return;
            }
          }
        } catch {
          // Detection errors (e.g. video not ready) are non-fatal; try again.
        }
        frameIndex += 1;
      }
      if (!cancelled) timer = window.setTimeout(() => void tick(), 160);
    }

    void (async () => {
      await setupNative();
      if (!cancelled) void tick();
    })();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [cameraState, view, busy, resolveToken, showFeedback, stopStream]);

  return (
    <div className="space-y-4 lg:flex lg:h-[calc(100dvh-11rem)] lg:flex-col lg:gap-4 lg:space-y-0">
      <div className="grid min-h-0 gap-4 lg:flex-1 lg:grid-cols-[1.05fr_1fr] lg:grid-rows-1">
        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          <div className="relative lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
          <Card className="overflow-hidden lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
            <CardHeader
              className="shrink-0"
              title="دوربین"
              description="بارکد QR یا خطی (Code128) را داخل کادر و افقی نگه دارید."
              icon="qr"
            />
            <div className="p-3.5 sm:p-4 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
              <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[#070f1c] lg:aspect-auto lg:min-h-0 lg:flex-1">
              <video
                ref={videoRef}
                muted
                playsInline
                aria-label="پیش‌نمایش دوربین اسکنر کارت"
                className={cn(
                  "absolute inset-0 h-full w-full object-cover transition-opacity",
                  cameraState === "live" ? "opacity-100" : "opacity-0",
                )}
              />
              {cameraState === "live" ? (
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-[12%] rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]"
                  />
                  <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-[0.6875rem] font-semibold text-white drop-shadow">
                    بارکد کارت را داخل کادر و افقی نگه دارید
                  </p>
                </>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center text-white">
                  {cameraState === "starting" ? (
                    <>
                      <Spinner className="h-7 w-7 text-white" />
                      <p className="text-xs font-semibold">در حال روشن کردن دوربین…</p>
                    </>
                  ) : (
                    <>
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10">
                        <Icon name="qr" className="h-6 w-6" />
                      </span>
                      <Button
                        type="button"
                        icon="qr"
                        variant="secondary"
                        onClick={() => void startCamera()}
                      >
                        {cameraState === "error" ? "تلاش مجدد دوربین" : "روشن کردن دوربین"}
                      </Button>
                      {cameraState === "error" && cameraError ? (
                        <p className="max-w-xs text-xs leading-6 text-white/90" role="alert">
                          {cameraError}
                        </p>
                      ) : (
                        <p className="max-w-xs text-[0.6875rem] leading-6 text-white/80">
                          برای اسکن با دوربین، دکمهٔ بالا را بزنید. اجازهٔ دسترسی به دوربین
                          را در مرورگر تأیید کنید.
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
            {cameraState === "live" ? (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-3 sm:gap-y-2">
                <p className="flex min-w-0 items-center gap-1.5 text-[0.6875rem] font-semibold leading-5 text-success-700">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full bg-success-600"
                  />
                  <span className="min-w-0">
                    دوربین فعال است — در حال جستجوی بارکد
                  </span>
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  icon="x"
                  onClick={stopCamera}
                  className="w-full shrink-0 whitespace-nowrap sm:w-auto"
                >
                  خاموش کردن دوربین
                </Button>
              </div>
            ) : null}
          </div>
          </Card>

          {feedback ? (
            <div
              data-scanner-feedback
              className="pointer-events-none absolute inset-x-2 top-full z-30 mt-2 sm:inset-x-4"
              onMouseEnter={() => setFeedbackPaused(true)}
              onMouseLeave={() => setFeedbackPaused(false)}
              onFocusCapture={() => setFeedbackPaused(true)}
              onBlurCapture={() => setFeedbackPaused(false)}
            >
              <Alert
                key={feedback.id}
                tone={feedback.tone}
                title={feedback.title}
                dismissible
                onDismiss={() => setFeedback(null)}
                className="toast-in pointer-events-auto shadow-pop"
              >
                {feedback.text}
              </Alert>
            </div>
          ) : null}
          </div>

          <Card className="shrink-0 overflow-hidden">
            <CardHeader title="ورود دستی کد کارت" icon="barcode" />
            <div className="p-3.5 sm:p-4">
              <form
                noValidate
                onSubmit={(event) => {
                  event.preventDefault();
                  if (busy) return;
                  void resolveToken(manualToken, "manual");
                }}
                className="space-y-3 lg:flex lg:items-end lg:gap-2 lg:space-y-0"
              >
                <div className="min-w-0 lg:flex-1">
                  <Field
                    label="کد کارت یا لینک /pass/…"
                    htmlFor="scan-manual-token"
                  >
                    <Input
                      ref={manualInputRef}
                      id="scan-manual-token"
                      name="token"
                      value={manualToken}
                      onChange={(event) => setManualToken(event.target.value)}
                      placeholder="مثلاً ۹۰۰۰… یا https://…/pass/…"
                      dir="ltr"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      className="text-left tabular"
                    />
                  </Field>
                </div>
                <Button
                  type="submit"
                  icon="search"
                  loading={busy && !view}
                  disabled={busy}
                  className="w-full lg:w-auto lg:shrink-0"
                >
                  بررسی کارت
                </Button>
              </form>
            </div>
          </Card>
        </div>

        {/* Scan result and history fill the column beside the camera and
            manual-entry column; on phones everything stacks normally. */}
        <div className="min-h-0 lg:relative">
          <div className="flex min-h-0 flex-col lg:absolute lg:inset-0">
            <section
              aria-live="polite"
              aria-atomic="true"
              aria-label="تاریخچه اسکن"
              tabIndex={0}
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              {view && !isMobile ? (
                <Card className="min-h-full overflow-hidden">
                  <CardHeader
                    title={`${view.student.firstName} ${view.student.lastName}`}
                    description={`کارت شناسایی — ${formatJalali(view.date, "weekday")}`}
                    icon="user"
                    action={<StatusBadge state={view.state} />}
                  />
                  <div className="space-y-4 p-3.5 sm:p-5">
                    <ScanResultInfo view={view} timeZone={timeZone} />
                    <ScanResultActions
                      view={view}
                      busy={busy}
                      onPunch={punch}
                      onNext={nextPerson}
                    />
                  </div>
                </Card>
              ) : (
                <Card className="flex min-h-full flex-col">
                  <EmptyState
                    icon="qr"
                    title="هنوز کارتی اسکن نشده است"
                    fill
                  />
                </Card>
              )}
            </section>
          </div>
        </div>
      </div>

      {isMobile && view ? (
        <Modal
          open
          onClose={nextPerson}
          title={`${view.student.firstName} ${view.student.lastName}`}
          description={`کارت شناسایی — ${formatJalali(view.date, "weekday")}`}
          busy={busy}
          footer={
            <ScanResultActions
              view={view}
              busy={busy}
              onPunch={punch}
              onNext={nextPerson}
              className="w-full"
            />
          }
        >
          <div className="space-y-4">
            <ScanResultInfo view={view} timeZone={timeZone} showStatus />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
