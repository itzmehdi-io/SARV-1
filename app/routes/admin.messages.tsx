import type { Route } from "./+types/admin.messages";
import { useEffect, useState } from "react";
import { Form, useFetcher, useNavigation } from "react-router";
import {
  requireAdmin,
  mutationGuard,
  adminMutationLimit,
  fail,
} from "~/.server/guards";
import { clientIp } from "~/.server/session";
import { listMessageRecipients } from "~/.server/services/students";
import { getSettings } from "~/.server/services/settings";
import { formatJalali } from "~/shared/date";
import { normalizeSearchText, toPersianDigits } from "~/shared/persian";
import type {
  ActionResult,
  AdminMessage,
  MessageAudience,
  MessageLabel,
} from "~/shared/types";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Textarea,
  Toast,
  toastKey,
} from "~/components/ui";
import { Icon } from "~/components/icons";
import { DangerHoverButton } from "~/components/animations";

const LABELS: Array<{
  value: MessageLabel;
  label: string;
  tone: "red" | "amber" | "green";
}> = [
  { value: "urgent", label: "فوری", tone: "red" },
  { value: "important", label: "مهم", tone: "amber" },
  { value: "normal", label: "عادی", tone: "green" },
];

const AUDIENCES: Array<{
  value: MessageAudience;
  label: string;
  hint: string;
}> = [
  {
    value: "all",
    label: "صفحه اصلی و اعضا",
    hint: "پیام در بالای صفحه اصلی و تمام صفحات اعضا نمایش داده میشود.",
  },
  {
    value: "members",
    label: "فقط صفحات اعضا",
    hint: "پیام فقط در پنل اعضا دیده میشود، نه در صفحه اصلی.",
  },
  {
    value: "users",
    label: "اعضای مشخص",
    hint: "پیام فقط برای اعضایی که انتخاب میکنید نمایش داده میشود.",
  },
];

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request);
  const { listMessages, listStudentNames } = await import(
    "~/.server/services/messages"
  );
  const [messages, students, settings] = await Promise.all([
    listMessages(),
    listMessageRecipients(),
    getSettings(),
  ]);
  const recipientIds = messages
    .filter((message) => message.audience === "users")
    .flatMap((message) => message.userIds);
  const studentNames = await listStudentNames(recipientIds);
  return {
    messages,
    students,
    grades: settings.grades,
    studentNames,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const admin = await requireAdmin(request);
  const guard = mutationGuard(request);
  if (guard) return guard;
  const limited = await adminMutationLimit(admin);
  if (limited) return limited;
  const service = await import("~/.server/services/messages");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "create");
  const ip = clientIp(request);
  if (!["create", "toggle", "delete"].includes(intent)) {
    return fail("درخواست نامعتبر است.");
  }

  if (intent === "delete") {
    await service.deleteMessage(String(form.get("id") ?? ""), admin, ip);
    return {
      ok: true as const,
      message: "پیام حذف شد.",
    } satisfies ActionResult;
  }
  if (intent === "toggle") {
    await service.setMessageActive(
      String(form.get("id") ?? ""),
      String(form.get("active") ?? "true") === "true",
      admin,
      ip,
    );
    return {
      ok: true as const,
      message: "وضعیت پیام تغییر کرد.",
    } satisfies ActionResult;
  }

  const body = String(form.get("body") ?? "").trim();
  const labelRaw = String(form.get("label") ?? "normal");
  if (!LABELS.some((item) => item.value === labelRaw)) {
    return fail("نوع پیام معتبر نیست.");
  }
  const label = labelRaw as MessageLabel;
  const audienceRaw = String(form.get("audience") ?? "");
  if (!AUDIENCES.some((item) => item.value === audienceRaw)) {
    // Never fail open to the public homepage on an unknown audience.
    return fail("مخاطبان پیام را مشخص کنید.");
  }
  const audience = audienceRaw as MessageAudience;
  const userIds = [
    ...new Set(
      form
        .getAll("userIds")
        .map(String)
        .filter((id) => id.length > 0),
    ),
  ];
  if (body.length < 2) return fail("متن پیام را وارد کنید.");
  if (body.length > 500) return fail("متن پیام حداکثر ۵۰۰ نویسه است.");
  if (userIds.length > 500) return fail("تعداد مخاطبان پیام بیش از حد است.");
  if (audience === "users" && userIds.length === 0) {
    return fail("حداقل یک عضو را انتخاب کنید.");
  }
  await service.createMessage({ body, label, audience, userIds, admin, ip });
  return {
    ok: true as const,
    message: "پیام منتشر شد.",
  } satisfies ActionResult;
}

export function meta() {
  return [{ title: "پیامها | سرو" }];
}

export default function AdminMessages({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const { messages, students, grades, studentNames } = loaderData;
  const fetcher = useFetcher<ActionResult>();
  const navigation = useNavigation();
  const sending = fetcher.state !== "idle";
  const publishing = navigation.state !== "idle";
  const [label, setLabel] = useState<MessageLabel>("normal");
  const [audience, setAudience] = useState<MessageAudience>("all");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [gradeFilter, setGradeFilter] = useState("");
  const [recipientsFor, setRecipientsFor] = useState<AdminMessage | null>(null);
  const [body, setBody] = useState("");

  // A successful publish clears the composer back to its initial state so the
  // previous message text and recipient selection do not linger.
  useEffect(() => {
    if (!actionData?.ok) return;
    setBody("");
    setLabel("normal");
    setAudience("all");
    setSelectedIds([]);
    setSearch("");
    setGradeFilter("");
    setPickerOpen(false);
  }, [actionData]);

  const visibleStudents = students.filter((student) => {
    const q = normalizeSearchText(search.trim());
    const matchesQuery =
      !q ||
      normalizeSearchText(
        `${student.firstName} ${student.lastName} ${student.seatNo} ${toPersianDigits(student.seatNo)}`,
      ).includes(q);
    const matchesGrade = !gradeFilter || student.grade === gradeFilter;
    return matchesQuery && matchesGrade;
  });

  function toggleStudent(id: string) {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
  }

  return (
    <div>
      <PageHeader title="ارسال پیام" />

      {actionData?.ok ? (
        <Toast key={toastKey(actionData)} tone="success">
          {actionData.message}
        </Toast>
      ) : actionData && !actionData.ok ? (
        <Toast key={toastKey(actionData)} tone="error">
          {actionData.error}
        </Toast>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex h-full flex-col overflow-hidden">
          <CardHeader title="پیام جدید" icon="message" />
          <Form method="post" className="grid gap-3.5 p-4 sm:p-5">
            <Field label="متن پیام" htmlFor="message-body" required>
              <Textarea
                id="message-body"
                name="body"
                rows={3}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="متن پیام خود را بنویسید…"
                required
              />
            </Field>
            <Field label="برچسب پیام" htmlFor="message-label">
              <Select
                id="message-label"
                name="label"
                value={label}
                onChange={(event) =>
                  setLabel(event.target.value as MessageLabel)
                }
              >
                {LABELS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="نحوه نمایش" htmlFor="message-audience">
              <Select
                id="message-audience"
                name="audience"
                value={audience}
                onChange={(event) =>
                  setAudience(event.target.value as MessageAudience)
                }
              >
                {AUDIENCES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </Field>
            <input type="hidden" name="intent" value="create" />
            {audience === "users" ? (
              <Field label="اعضای موردنظر">
                {selectedIds.map((id) => (
                  <input key={id} type="hidden" name="userIds" value={id} />
                ))}
                <Button
                  type="button"
                  variant="outline"
                  icon="users"
                  onClick={() => setPickerOpen(true)}
                >
                  {selectedIds.length === 0
                    ? "انتخاب اعضا"
                    : `${toPersianDigits(selectedIds.length)} عضو انتخاب شد`}
                </Button>
                {selectedIds.length > 0 ? (
                  <RecipientNames
                    ids={selectedIds}
                    names={Object.fromEntries(
                      students.map((student) => [
                        student.id,
                        `${student.firstName} ${student.lastName}`.trim(),
                      ]),
                    )}
                    onOpen={() => setPickerOpen(true)}
                  />
                ) : null}
              </Field>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" loading={publishing} icon="check">
                انتشار پیام
              </Button>
            </div>
          </Form>
        </Card>

        <Card
          className="flex h-full flex-col overflow-hidden"
          data-tour-id="messages-list"
        >
          <CardHeader
            title="پیامهای منتشرشده"
            description={`${toPersianDigits(messages.length)} پیام`}
            icon="list"
          />
          {messages.length === 0 ? (
            <EmptyState
              fill
              title="پیامی ثبت نشده است"
              icon="message"
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  icon="message"
                  onClick={() =>
                    document.getElementById("message-body")?.focus()
                  }
                >
                  نوشتن اولین پیام
                </Button>
              }
            />
          ) : (
            <ul className="divide-y divide-ink-100">
              {messages.map((message) => (
                <li key={message.id} className="space-y-2 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="max-w-2xl whitespace-pre-wrap text-xs font-semibold text-ink-800">
                      {message.body}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        tone={
                          LABELS.find((item) => item.value === message.label)
                            ?.tone ?? "green"
                        }
                      >
                        {LABELS.find((item) => item.value === message.label)
                          ?.label ?? "عادی"}
                      </Badge>
                      <Badge tone={message.isActive ? "green" : "slate"}>
                        {message.isActive ? "فعال" : "غیرفعال"}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-[0.625rem] text-ink-500">
                    {AUDIENCES.find((item) => item.value === message.audience)
                      ?.label ?? message.audience}
                    {message.audience === "users"
                      ? ` • ${toPersianDigits(message.userIds.length)} عضو`
                      : ""}
                    {" • "}
                    {formatJalali(message.createdAt.slice(0, 10))}
                  </p>
                  {message.audience === "users" ? (
                    <RecipientNames
                      ids={message.userIds}
                      names={studentNames}
                      onOpen={() => setRecipientsFor(message)}
                    />
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <fetcher.Form method="post">
                      <input type="hidden" name="intent" value="toggle" />
                      <input type="hidden" name="id" value={message.id} />
                      <input
                        type="hidden"
                        name="active"
                        value={message.isActive ? "false" : "true"}
                      />
                      <Button
                        type="submit"
                        size="xs"
                        variant="outline"
                        disabled={sending}
                      >
                        {message.isActive ? "غیرفعال کردن" : "فعال کردن"}
                      </Button>
                    </fetcher.Form>
                    <fetcher.Form method="post">
                      <input type="hidden" name="intent" value="delete" />
                      <input type="hidden" name="id" value={message.id} />
                      <Button
                        type="submit"
                        size="xs"
                        variant="danger"
                        disabled={sending}
                      >
                        حذف
                      </Button>
                    </fetcher.Form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="انتخاب اعضا"
        description="جستجو، فیلتر و انتخاب اعضای موردنظر"
        wide
        footer={
          <>
            <DangerHoverButton
              type="button"
              onClick={() => setPickerOpen(false)}
            >
              انصراف
            </DangerHoverButton>
            <Button
              type="button"
              onClick={() => setPickerOpen(false)}
              icon="check"
            >
              تأیید ({toPersianDigits(selectedIds.length)})
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="جستجوی نام، شماره صندلی…"
              aria-label="جستجوی اعضا"
            />
            <Select
              value={gradeFilter}
              onChange={(event) => setGradeFilter(event.target.value)}
              aria-label="فیلتر پایه تحصیلی"
            >
              <option value="">همه پایه ها</option>
              {grades.map((grade) => (
                <option key={grade} value={grade}>
                  {grade}
                </option>
              ))}
            </Select>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-ink-200">
            {visibleStudents.length === 0 ? (
              <div className="p-6 text-center text-xs text-ink-500">
                عضوی با این مشخصات پیدا نشد.
              </div>
            ) : (
              <ul className="divide-y divide-ink-100">
                {visibleStudents.map((student) => {
                  const checked = selectedIds.includes(student.id);
                  return (
                    <li key={student.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition hover:bg-ink-50">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleStudent(student.id)}
                          className="h-4 w-4 accent-brand-600"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-bold text-ink-800">
                            {student.firstName} {student.lastName}
                          </span>
                          <span className="mt-0.5 block text-[0.625rem] text-ink-500">
                            صندلی {toPersianDigits(student.seatNo)}
                            {student.grade ? ` • ${student.grade}` : ""}
                          </span>
                        </span>
                        {checked ? <Badge tone="green">انتخاب شد</Badge> : null}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(recipientsFor)}
        onClose={() => setRecipientsFor(null)}
        title="گیرندگان پیام"
        description={
          recipientsFor
            ? `این پیام برای ${toPersianDigits(recipientsFor.userIds.length)} عضو ارسال شده است.`
            : undefined
        }
        footer={
          <DangerHoverButton
            type="button"
            onClick={() => setRecipientsFor(null)}
          >
            بستن
          </DangerHoverButton>
        }
      >
        {recipientsFor && recipientsFor.userIds.length > 0 ? (
          <ul className="max-h-80 space-y-1.5 overflow-y-auto pe-1">
            {recipientsFor.userIds.map((id, index) => (
              <li
                key={`${id}-${index}`}
                className="flex items-center gap-2.5 rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-card text-[0.625rem] font-bold text-ink-500 ring-1 ring-ink-200">
                  {toPersianDigits(index + 1)}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink-800">
                  {studentNames[id] ?? "عضو حذف‌شده"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-center text-xs text-ink-500">
            گیرنده‌ای ثبت نشده است.
          </p>
        )}
      </Modal>
    </div>
  );
}

/** Compact recipient preview: three names plus the remaining count. */
function RecipientNames({
  ids,
  names,
  onOpen,
}: {
  ids: string[];
  names: Record<string, string>;
  onOpen: () => void;
}) {
  if (ids.length === 0) return null;
  const resolved = ids.map((id) => names[id] ?? "عضو حذف‌شده");
  const preview = resolved.slice(0, 3);
  const rest = resolved.length - preview.length;
  return (
    <button
      type="button"
      onClick={onOpen}
      title="نمایش همه گیرندگان"
      className="flex w-full max-w-2xl items-start gap-1.5 rounded-lg bg-ink-50/70 px-2.5 py-1.5 text-right text-[0.625rem] text-ink-600 ring-1 ring-ink-200/70 transition hover:bg-ink-100/80 hover:ring-ink-300"
    >
      <Icon name="users" className="mt-0.5 h-3 w-3 shrink-0 text-ink-500" />
      <span className="min-w-0 leading-5">
        <span className="font-semibold text-ink-700">{preview.join("، ")}</span>
        {rest > 0 ? (
          <span className="font-bold text-brand-700">
            {" "}
            + {toPersianDigits(rest)} نفر دیگر
          </span>
        ) : null}
      </span>
    </button>
  );
}
