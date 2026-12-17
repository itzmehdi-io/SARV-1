import type { AdminMessage } from "~/shared/types";
import { Icon } from "./icons";

/** Compact announcement strip used at the top of the home and member pages. */
export function MessageBanners({ messages }: { messages: AdminMessage[] }) {
  if (messages.length === 0) return null;
  return (
    <div className="no-print mb-4 space-y-2">
      {messages.map((message) => {
        const tone =
          message.label === "urgent"
            ? "border-danger-200 bg-danger-50 text-danger-900"
            : message.label === "important"
              ? "border-warning-200 bg-warning-50 text-warning-900"
              : "border-success-200 bg-success-50 text-success-900";
        return (
        <div
          key={message.id}
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs leading-6 shadow-card ${tone}`}
        >
          <Icon name="spark" className="mt-0.5 h-4 w-4 shrink-0 opacity-70" />
          <p className="min-w-0 flex-1 whitespace-pre-wrap font-semibold">
            {message.body}
          </p>
        </div>
        );
      })}
    </div>
  );
}
