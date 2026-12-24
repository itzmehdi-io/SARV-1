import type {
  SupportTicket,
  SupportTicketMessage,
  SupportTicketStatusEvent,
} from "~/shared/types";

export type SupportTimelineEntry =
  | { kind: "message"; message: SupportTicketMessage; continuation: boolean }
  | { kind: "event"; event: SupportTicketStatusEvent };

/**
 * Merge messages and close/reopen status events in chronological order. Older
 * tickets closed before status events existed fall back to `closedAt`, so the
 * thread always ends with a closing divider when it is currently closed.
 */
export function buildSupportTimeline(
  ticket: SupportTicket,
): SupportTimelineEntry[] {
  const events: SupportTicketStatusEvent[] =
    ticket.statusEvents.length > 0
      ? ticket.statusEvents
      : ticket.status === "done" && ticket.closedAt
        ? [
            {
              id: `closed-${ticket.id}`,
              type: "closed",
              createdAt: ticket.closedAt,
            },
          ]
        : [];

  const entries: Array<SupportTimelineEntry & { order: number }> = [];
  let order = 0;
  ticket.messages.forEach((message, index) => {
    entries.push({
      kind: "message",
      message,
      continuation:
        index > 0 &&
        ticket.messages[index - 1]?.senderRole === message.senderRole,
      order: order++,
    });
  });
  for (const event of events) {
    entries.push({ kind: "event", event, order: order++ });
  }
  entries.sort((a, b) => {
    const byTime =
      Date.parse(a.kind === "event" ? a.event.createdAt : a.message.createdAt) -
      Date.parse(b.kind === "event" ? b.event.createdAt : b.message.createdAt);
    if (byTime !== 0) return byTime;
    // At the same instant keep messages before status changes.
    if (a.kind !== b.kind) return a.kind === "message" ? -1 : 1;
    return a.order - b.order;
  });
  return entries.map(({ order: _order, ...entry }) => entry);
}
