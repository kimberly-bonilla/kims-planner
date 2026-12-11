import { describe, expect, it } from "vitest";
import { currentEventId } from "@/components/app-shell/nav-items";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const other = "33333333-3333-4333-8333-333333333333";
const nav = { eventIds: [a, b], fallbackEventId: a };

describe("currentEventId", () => {
  it("uses the event whose page is open", () => {
    expect(currentEventId(`/app/events/${b}`, nav)).toBe(b);
    expect(currentEventId(`/app/events/${b}/guests`, nav)).toBe(b);
  });
  it("falls back outside event pages and for events that aren't the user's", () => {
    expect(currentEventId("/app/vendors", nav)).toBe(a);
    expect(currentEventId("/app/events/new", nav)).toBe(a);
    expect(currentEventId(`/app/events/${other}`, nav)).toBe(a);
    expect(currentEventId("/app", { eventIds: [], fallbackEventId: null })).toBeNull();
  });
});
