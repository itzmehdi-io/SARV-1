import type { Route } from "./+types/me";
import { useMemo } from "react";
import { Outlet, useLocation } from "react-router";
import { requireStudent } from "~/.server/guards";
import { publicOrigin } from "~/.server/origin";
import { getSettings } from "~/.server/services/settings";
import { countStudentAttendance } from "~/.server/services/attendance";
import { countWaitingTicketsForStudent } from "~/.server/services/support-tickets";
import { getStudentNotifications } from "~/.server/services/notifications";
import { getStudent } from "~/.server/services/students";
import { todayLocalDate } from "~/shared/date";
import { membershipState } from "~/shared/membership";
import { PortalShell, type NavItem } from "~/components/shell";
import { MessageBanners } from "~/components/message-banners";
import { OnboardingProvider } from "~/components/onboarding";
import {
  FIRST_PUNCH_STEPS,
  FIRST_PUNCH_TOUR_ID,
  MEMBER_SLIDES,
  MEMBER_STEPS,
} from "~/components/onboarding/member-steps";
import type { TourSpec } from "~/components/onboarding/types";

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireStudent(request);
  const settings = await getSettings();
  const date = todayLocalDate(settings.timezone);
  const { listActiveMessages } = await import("~/.server/services/messages");
  const messages = await listActiveMessages({
    surface: "member",
    studentId: user.studentId,
  });
  const membership = membershipState(
    user.membershipStart,
    user.membershipEnd,
    date,
  );
  const membershipActive = membership.state === "active";
  // Expired members still receive the expiration notice in the header even
  // though the rest of the panel stays locked.
  const showNotifications = membershipActive || membership.state === "expired";
  const { pathname } = new URL(request.url);
  // Unapproved members get the panel shell and a locked dashboard/membership
  // screen; individual section loaders enforce their own active-membership
  // guard so single-fetch parent requests (`/me.data`) never redirect-loop.
  const attendanceCount = membershipActive
    ? await countStudentAttendance(user.studentId)
    : 0;
  const [waitingTickets, notifications] = await Promise.all([
    membershipActive
      ? countWaitingTicketsForStudent(user.studentId)
      : Promise.resolve(0),
    showNotifications
      ? getStudentNotifications(user.studentId)
      : Promise.resolve([]),
  ]);
  // The guide's real-card preview only renders on the dashboard/card pages,
  // so the card token and national ID are only sent there — not in every
  // panel page's loader payload, and never minted from the layout loader.
  // (The dashboard/card loaders mint a token when one is still missing.)
  const showCard = pathname === "/me" || pathname === "/me/card";
  const student = showCard ? await getStudent(user.studentId) : null;
  const origin = publicOrigin(request);
  const card =
    student && student.seatNo > 0 && student.cardToken
      ? {
          firstName: student.firstName,
          lastName: student.lastName,
          nationalId: student.nationalId,
          seatNo: student.seatNo,
          grade: student.grade,
          school: student.school,
          membershipStart: student.membershipStart,
          membershipEnd: student.membershipEnd,
          token: student.cardToken,
          passUrl: `${origin}/pass/${student.cardToken}`,
        }
      : null;
  return {
    // The shell only needs name/seat; keep the national ID and card token
    // out of the layout payload entirely.
    user: { ...user, nationalId: "", cardToken: null },
    campName: settings.campName,
    date,
    messages,
    waitingTickets,
    notifications,
    membershipActive,
    firstPunchEnabled: membershipActive && attendanceCount === 0,
    card,
  };
}

const NAV: NavItem[] = [
  { to: "/me", label: "داشبورد", icon: "home", end: true },
  { to: "/me/attendance", label: "ثبت حضور", icon: "clock" },
  { to: "/me/history", label: "سوابق", icon: "calendar" },
  { to: "/me/payments", label: "پرداخت‌ها", icon: "card" },
  { to: "/me/membership", label: "تمدید عضویت", icon: "ticket" },
  { to: "/me/card", label: "کارت عضویت", icon: "card" },
  {
    to: "/me/support",
    label: "تیکت پشتیبانی",
    icon: "message",
    badgeTone: "amber",
  },
  { to: "/me/profile", label: "پروفایل", icon: "user" },
];

export default function MeLayout({ loaderData }: Route.ComponentProps) {
  const {
    user,
    campName,
    date,
    messages,
    waitingTickets,
    notifications,
    membershipActive,
    firstPunchEnabled,
    card,
  } = loaderData;
  const { pathname } = useLocation();
  const locked = !membershipActive;
  // The card page is a clean print surface: no announcement banner there.
  const showBanners = pathname !== "/me/card";
  const nav = useMemo(
    () =>
      NAV.map((item) => {
        // Locked members keep renewal and support reachable; every other
        // section stays disabled until the membership is approved.
        if (
          locked &&
          item.to !== "/me/membership" &&
          item.to !== "/me/support"
        ) {
          return {
            ...item,
            disabled: true,
            badge: undefined,
            hint: "پس از تایید درخواست، پنل کاربری شما فعال می‌شود",
          };
        }
        return item.to === "/me/support"
          ? { ...item, badge: waitingTickets }
          : item;
      }),
    [waitingTickets, locked],
  );

  // The follow-up tour runs only when the membership is active and the member
  // has never recorded attendance — i.e. right before their first punch.
  const secondary = useMemo<TourSpec>(
    () => ({
      id: FIRST_PUNCH_TOUR_ID,
      title: "راهنمای اولین ثبت حضور",
      enabled: firstPunchEnabled,
      steps: FIRST_PUNCH_STEPS,
    }),
    [firstPunchEnabled],
  );

  return (
    <OnboardingProvider
      role="member"
      userId={user.studentId}
      userName={`${user.firstName} ${user.lastName}`}
      steps={locked ? [] : MEMBER_STEPS}
      slides={locked ? [] : MEMBER_SLIDES}
      secondary={secondary}
      card={card}
      homePath="/me"
      disabled={locked}
    >
      <PortalShell
        user={user}
        nav={nav}
        campName={campName}
        date={date}
        notifications={notifications}
      >
        <MessageBanners messages={showBanners ? messages : []} />
        <Outlet />
      </PortalShell>
    </OnboardingProvider>
  );
}
