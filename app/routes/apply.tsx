import type { Route } from "./+types/apply";
import { redirect } from "react-router";
import { localDateString } from "~/shared/date";
import { membershipState } from "~/shared/membership";
import {
  MembershipPage,
  action,
  loader as membershipLoader,
} from "./me.membership";

// The seat/receipt step shares its data and mutation logic with the renewal
// screen; only the surrounding layout and status banner differ.
export { action };

type MembershipLoaderArgs = Parameters<typeof membershipLoader>[0];

export async function loader(args: Route.LoaderArgs) {
  const data = await membershipLoader(args as unknown as MembershipLoaderArgs);
  // Active members belong in the panel — including one with a pending renewal,
  // who follows the request on the renewal page instead of /apply. When the
  // request was just approved, the dashboard shows the success message.
  if (
    data.membership &&
    membershipState(data.membership.start, data.membership.end, data.today)
      .state === "active"
  ) {
    // The request list groups pending first, so `some(approved)` would also
    // match an old approval (or an active member's pending renewal). Only a
    // fresh approval of the newest request, with nothing pending, gets the
    // success toast on the dashboard.
    const latest = [...data.requests].sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )[0];
    const approvedToday = Boolean(
      latest &&
        latest.status === "approved" &&
        !data.pending &&
        latest.reviewedAt &&
        localDateString(latest.reviewedAt, data.timezone) === data.today,
    );
    throw redirect(approvedToday ? "/me?approved=1" : "/me");
  }
  return data;
}

export function meta() {
  return [
    {
      title: "سامانه هوشمند حضور و غیاب | انتخاب صندلی و بارگذاری رسید پرداخت"
    },
  ];
}

export default function ApplyPage(props: Route.ComponentProps) {
  return <MembershipPage loaderData={props.loaderData} standalone />;
}
