import { data } from "react-router";
import { NotFoundPage } from "~/components/not-found-page";

export function meta() {
  return [{ title: "صفحه پیدا نشد | سرو" }];
}

// Keep the branded 404 page while returning a real 404 status for crawlers and
// clients that rely on HTTP semantics.
export function loader() {
  return data(null, { status: 404 });
}

export default function NotFound() {
  return <NotFoundPage />;
}
