import { redirect } from "react-router";

/**
 * The audit trail is no longer an admin section: it lives on its own page at
 * `/log` and only the operator accounts listed there can open it. Old links
 * keep working by being forwarded to that page, where the access check runs.
 */
export function loader() {
  return redirect("/log");
}

export default function AdminAuditRedirect() {
  return null;
}
