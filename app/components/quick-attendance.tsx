import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { formatJalali, localTimeString } from "~/shared/date";
import type { ActionResult } from "~/shared/types";
import { Button, Modal, Toast, toastKey } from "./ui";
import { DangerHoverButton } from "./animations";
import {
  AttendanceTimePanel,
  type AttendanceTimeMode,
} from "./attendance-time-panel";

export type QuickAttendanceStudent = {
  id: string;
  firstName: string;
  lastName: string;
};

/**
 * Quick punch dialog used by the admin dashboard and the member detail page.
 *
 * Instead of silently stamping "now", it lets the admin pick between the
 * current moment and a manual time. When the member is already inside, the
 * recorded entry is shown and only the exit is edited.
 */
export function QuickAttendanceModal({
  open,
  onClose,
  student,
  date,
  timeZone,
  openSession,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  student: QuickAttendanceStudent | null;
  date: string;
  timeZone: string;
  openSession?: { id: string; entryTime: string } | null;
  onDone?: () => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const busy = fetcher.state !== "idle";
  // Snapshot the session when the dialog opens. After a successful submit the
  // route loaders revalidate while the dialog is still closing; without the
  // snapshot a freshly created entry would turn this same dialog into the exit
  // form before it disappears.
  const [session, setSession] = useState<{
    id: string;
    entryTime: string;
  } | null>(() => (open ? (openSession ?? null) : null));
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSession(openSession ?? null);
  }
  const activeSession = open ? session : null;
  const isExit = Boolean(activeSession);
  const [result, setResult] = useState<ActionResult | null>(null);
  const awaiting = useRef(false);
  const baseline = useRef<ActionResult | undefined>(undefined);

  const [mode, setMode] = useState<AttendanceTimeMode>("now");
  const [entryTime, setEntryTime] = useState("08:00");
  const [exitTime, setExitTime] = useState("");
  const [currentTime, setCurrentTime] = useState("");

  useEffect(() => {
    if (!open) return;
    const now = localTimeString(new Date(), timeZone);
    setMode("now");
    setCurrentTime(now);
    setEntryTime(session ? session.entryTime : now);
    setExitTime(session ? now : "");
    setResult(null);
    awaiting.current = false;
  }, [open, student?.id, date, timeZone, session]);

  // The "now" preview should not freeze at the moment the dialog opened.
  useEffect(() => {
    if (!open || mode !== "now") return;
    const tick = () => setCurrentTime(localTimeString(new Date(), timeZone));
    tick();
    const timer = window.setInterval(tick, 15_000);
    return () => window.clearInterval(timer);
  }, [open, mode, timeZone]);

  useEffect(() => {
    if (!awaiting.current) return;
    const data = fetcher.data;
    if (fetcher.state !== "idle" || !data || data === baseline.current) return;
    awaiting.current = false;
    setResult(data);
    if (data.ok) {
      onClose();
      onDone?.();
    }
  }, [fetcher.state, fetcher.data, onDone, onClose]);

  const safeClose = () => {
    if (busy) return;
    onClose();
  };

  if (!student) return null;
  const studentId = student.id;

  function submit() {
    if (busy) return;
    if (activeSession && mode === "manual" && !exitTime.trim()) {
      setResult({ ok: false, error: "ساعت خروج را وارد کنید." });
      return;
    }
    awaiting.current = true;
    baseline.current = fetcher.data;
    setResult(null);
    if (activeSession) {
      if (mode === "now") {
        fetcher.submit(
          {
            intent: "update",
            id: activeSession.id,
            entryTime: activeSession.entryTime,
            // Empty exitTime plus exitNow lets the server stamp its own clock.
            exitTime: "",
            exitNow: "1",
          },
          { method: "post", action: "/admin/attendance" },
        );
      } else {
        fetcher.submit(
          {
            intent: "update",
            id: activeSession.id,
            entryTime: activeSession.entryTime,
            exitTime: exitTime.trim(),
          },
          { method: "post", action: "/admin/attendance" },
        );
      }
      return;
    }
    fetcher.submit(
      {
        intent: "create",
        studentId,
        date,
        entryTime: mode === "now" ? "" : entryTime,
        exitTime: mode === "manual" ? exitTime.trim() : "",
      },
      { method: "post", action: "/admin/attendance" },
    );
  }

  return (
    <Modal
      open={open}
      onClose={safeClose}
      busy={busy}
      title={isExit ? "ثبت خروج" : "ثبت حضور"}
      description={`${student.firstName} ${student.lastName} — ${formatJalali(date, "weekday")}`}
      footer={
        <>
          <DangerHoverButton type="button" onClick={safeClose} disabled={busy}>
            انصراف
          </DangerHoverButton>
          <Button type="button" icon="check" loading={busy} onClick={submit}>
            {isExit ? "ثبت خروج" : "ثبت حضور"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <AttendanceTimePanel
          isExit={isExit}
          recordedEntryTime={activeSession?.entryTime ?? null}
          mode={mode}
          onModeChange={setMode}
          currentTime={currentTime}
          entryTime={entryTime}
          onEntryTimeChange={setEntryTime}
          exitTime={exitTime}
          onExitTimeChange={setExitTime}
          allowOptionalExit
          idPrefix="quick"
        />

        {result && !result.ok ? (
          <Toast
            key={toastKey(result)}
            tone="error"
            position="bottom-left"
            autoHideMs={7000}
          >
            {result.error}
          </Toast>
        ) : null}
      </div>
    </Modal>
  );
}
