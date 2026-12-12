"use client";

import { createContext, useContext } from "react";

const EventReadOnlyContext = createContext(false);

/**
 * Tells an event's pages whether it is read-only (Slice 13b: an extra event
 * after Premium ends). Pages hide their add, edit and delete controls; the
 * database refuses the changes either way.
 */
export function EventReadOnlyProvider({ readOnly, children }: { readOnly: boolean; children: React.ReactNode }) {
  return <EventReadOnlyContext.Provider value={readOnly}>{children}</EventReadOnlyContext.Provider>;
}

/** True when the current event can be viewed but not changed. */
export function useEventReadOnly(): boolean {
  return useContext(EventReadOnlyContext);
}
