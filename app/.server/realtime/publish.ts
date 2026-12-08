import type { LiveEvent } from "~/shared/types";

/**
 * Fan-out point for attendance changes.
 *
 * On Workers this forwarded to the `LiveAttendanceDO` Durable Object, which
 * held the open sockets. Self-hosted, the WebSocket hub registers itself here
 * at boot (see `realtime/hub.ts`); until it does, publishes are dropped
 * rather than thrown, because the client already falls back to polling when
 * no socket is available.
 */

export type LivePublisher = {
  publish(event: LiveEvent): Promise<void>;
};

let publisher: LivePublisher | null = null;

export function setLivePublisher(next: LivePublisher | null): void {
  publisher = next;
}

export async function publishLive(event: LiveEvent): Promise<void> {
  if (!publisher) return;
  try {
    await publisher.publish(event);
  } catch (error) {
    console.error("live publish failed", error);
  }
}
