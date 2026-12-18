import type { Route } from "./+types/apply";
import { redirect } from "react-router";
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
    const approved = data.requests.some((row) => row.status === "approved");
    throw redirect(approved ? "/me?approved=1" : "/me");
  }
  return data;
}

export function meta() {
  return [
    {
      title: "انتخاب صندلی و رسید | سامانه هوشمند حضور و غیاب",
    },
  ];
}

export default function ApplyPage(props: Route.ComponentProps) {
  return <MembershipPage loaderData={props.loaderData} standalone />;
}
