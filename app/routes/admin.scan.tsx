import type { Route } from "./+types/admin.scan";
import { requireAdmin } from "~/.server/guards";
import { getSettings } from "~/.server/services/settings";
import { CardScanner } from "~/components/card-scanner";
import { PageHeader } from "~/components/ui";

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const settings = await getSettings();
  return {
    timeZone: settings.timezone,
  };
}

export function meta() {
  return [{ title: "اسکنر کارت | سرو" }];
}

export default function AdminScanPage({ loaderData }: Route.ComponentProps) {
  return (
    <div>
      <PageHeader title="اسکنر کارت اعضا" />
      <CardScanner timeZone={loaderData.timeZone} />
    </div>
  );
}
