import type { Route } from "./+types/me";
import { useMemo } from "react";
import { redirect } from "react-router";
import { Outlet, useLocation } from "react-router";
import { requireStudent } from "~/.server/guards";
import { getSettings } from "~/.server/services/settings";
import { countStudentAttendance } from "~/.server/services/attendance";
import { getStudent } from "~/.server/services/students";
import { ensureCardToken } from "~/.server/services/registrations";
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
  const membershipActive =
    membershipState(user.membershipStart, user.membershipEnd, date).state ===
    "active";
  // Only members without an active membership are held on the registration
  // step. An active member who renews keeps full access to the panel and sees
  // the pending request on the renewal page instead.
  const { pathname } = new URL(request.url);
  if (!membershipActive && pathname !== "/me/password") {
    throw redirect("/apply");
  }
  const [attendanceCount, student] = await Promise.all([
    membershipActive ? countStudentAttendance(user.studentId) : Promise.resolve(0),
    getStudent(user.studentId),
  ]);
  const token =
    student && student.seatNo > 0
      ? await ensureCardToken(user.studentId)
      : null;
  // The member's real membership card, shown in the panel guide preview.
  const origin = new URL(request.url).origin;
  const card =
    student && student.seatNo > 0 && token
      ? {
          firstName: student.firstName,
          lastName: student.lastName,
          nationalId: student.nationalId,
          seatNo: student.seatNo,
          grade: student.grade,
          school: student.school,
          membershipStart: student.membershipStart,
          membershipEnd: student.membershipEnd,
          token,
          passUrl: `${origin}/pass/${token}`,
        }
      : null;
  return {
    user,
    campName: settings.campName,
    date,
    messages,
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
  { to: "/me/profile", label: "پروفایل", icon: "user" },
];

export default function MeLayout({ loaderData }: Route.ComponentProps) {
  const { user, campName, date, messages, firstPunchEnabled, card } = loaderData;
  const { pathname } = useLocation();
  // The card page is a clean print surface: no announcement banner there.
  const showBanners = pathname !== "/me/card";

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
      steps={MEMBER_STEPS}
      slides={MEMBER_SLIDES}
      secondary={secondary}
      card={card}
      homePath="/me"
    >
      <PortalShell user={user} nav={NAV} campName={campName} date={date}>
        <MessageBanners messages={showBanners ? messages : []} />
        <Outlet />
      </PortalShell>
    </OnboardingProvider>
  );
}
