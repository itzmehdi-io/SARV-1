import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("login", "routes/login.tsx"),
  route("register", "routes/register.tsx"),
  route("apply", "routes/apply.tsx"),
  route("logout", "routes/logout.tsx"),
  route("pass/:token", "routes/pass.$token.tsx"),
  route("log", "routes/log.tsx"),
  route("design", "routes/design.tsx"),

  route("me", "routes/me.tsx", [
    index("routes/me.dashboard.tsx"),
    route("attendance", "routes/me.attendance.tsx"),
    route("history", "routes/me.history.tsx"),
    route("payments", "routes/me.payments.tsx"),
    route("membership", "routes/me.membership.tsx"),
    route("card", "routes/me.card.tsx"),
    route("profile", "routes/me.profile.tsx"),
    route("password", "routes/me.password.tsx"),
  ]),

  route("admin", "routes/admin.tsx", [
    index("routes/admin.dashboard.tsx"),
    route("students", "routes/admin.students.tsx"),
    route("students/new", "routes/admin.students.new.tsx"),
    route("students/template", "routes/admin.students.template.tsx"),
    route("students/:id", "routes/admin.students.$id.tsx"),
    route("students/:id/card", "routes/admin.students.$id.card.tsx"),
    route("cards", "routes/admin.cards.tsx"),
    route("requests", "routes/admin.requests.tsx"),
    route("requests/:id", "routes/admin.requests.$id.tsx"),
    route("requests/:id/receipt", "routes/admin.requests.$id.receipt.ts"),
    route("payments", "routes/admin.payments.tsx"),
    route("attendance", "routes/admin.attendance.tsx"),
    route("seats", "routes/admin.seats.tsx"),
    route("seats/print", "routes/admin.seats.print.tsx"),
    route("reports", "routes/admin.reports.tsx"),
    route("messages", "routes/admin.messages.tsx"),
    route("settings", "routes/admin.settings.tsx"),
    route("admins", "routes/admin.admins.tsx"),
    route("audit", "routes/admin.audit.tsx"),
  ]),

  route("api/public/attendance", "routes/api.public.attendance.ts"),
  route("api/public/live", "routes/api.public.live.ts"),
  route("api/me/punch", "routes/api.me.punch.ts"),
  route("api/admin/export", "routes/api.admin.export.ts"),
  route("api/admin/scan", "routes/api.admin.scan.ts"),

  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
