"use client";

import { useEffect } from "react";
import { markConversationRead } from "@/app/(app)/app/events/[eventId]/hub/actions";

/**
 * Marks the open conversation read once it's on screen. Done from the browser,
 * not while the page renders, so a link that is only prefetched stays unread.
 */
export function MarkRead({ conversationId, upTo }: { conversationId: string; upTo: string }) {
  useEffect(() => {
    // If this fails the conversation just stays unread, and opening it again retries.
    markConversationRead(conversationId, upTo).catch(() => {});
  }, [conversationId, upTo]);
  return null;
}
