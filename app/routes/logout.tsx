import { redirect } from "react-router";
import { mutationGuard } from "~/.server/guards";
import { destroySession } from "~/.server/session";

export async function action({ request }: { request: Request }) {
  const guard = mutationGuard(request);
  if (guard) return guard;
  const cookie = await destroySession(request);
  return redirect("/", { headers: { "Set-Cookie": cookie } });
}

export async function loader() {
  return redirect("/");
}
