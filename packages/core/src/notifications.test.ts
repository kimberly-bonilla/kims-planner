import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_TYPES,
  formatRelativeTime,
  formatUnreadCount,
  isSafeAppLink,
  notificationTypeLabel,
} from "./notifications";

describe("notification types", () => {
  it("has a label for every type, and a fallback", () => {
    for (const t of NOTIFICATION_TYPES) expect(notificationTypeLabel(t)).not.toBe("Notification");
    expect(notificationTypeLabel("rsvp_update")).toBe("RSVP update");
    expect(notificationTypeLabel("something_new")).toBe("Notification");
  });
});

describe("isSafeAppLink", () => {
  it("allows paths inside the app", () => {
    expect(isSafeAppLink("/app")).toBe(true);
    expect(isSafeAppLink("/app/events/123/guests")).toBe(true);
    expect(isSafeAppLink("/app/events/123/calendar?view=week&date=2027-06-03")).toBe(true);
  });
  it("refuses anything else", () => {
    for (const bad of [null, undefined, "", "https://evil.example", "//evil.example", "/login", "/apps", "/app evil", "/app\\evil", "app/events", " /app"]) {
      expect(isSafeAppLink(bad)).toBe(false);
    }
  });
});

describe("formatUnreadCount", () => {
  it("is empty for nothing unread", () => {
    expect(formatUnreadCount(0)).toBe("");
    expect(formatUnreadCount(-1)).toBe("");
    expect(formatUnreadCount(Number.NaN)).toBe("");
  });
  it("caps at 99+", () => {
    expect(formatUnreadCount(1)).toBe("1");
    expect(formatUnreadCount(99)).toBe("99");
    expect(formatUnreadCount(100)).toBe("99+");
  });
});

describe("formatRelativeTime", () => {
  const now = new Date("2027-06-03T15:00:00Z");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const MIN = 60_000;
  const HOUR = 60 * MIN;

  it("uses minutes and hours for today", () => {
    expect(formatRelativeTime(ago(10_000), now, "UTC")).toBe("Just now");
    expect(formatRelativeTime(new Date(now.getTime() + 5000), now, "UTC")).toBe("Just now");
    expect(formatRelativeTime(ago(MIN), now, "UTC")).toBe("1 minute ago");
    expect(formatRelativeTime(ago(59 * MIN), now, "UTC")).toBe("59 minutes ago");
    expect(formatRelativeTime(ago(HOUR), now, "UTC")).toBe("1 hour ago");
    expect(formatRelativeTime(ago(14 * HOUR), now, "UTC")).toBe("14 hours ago");
  });

  it("uses calendar days, not 24-hour blocks", () => {
    // 15:00 back to 23:30 the day before is under 24 hours, but it was yesterday.
    expect(formatRelativeTime("2027-06-02T23:30:00Z", now, "UTC")).toBe("Yesterday");
    expect(formatRelativeTime("2027-05-30T09:00:00Z", now, "UTC")).toBe("4 days ago");
    expect(formatRelativeTime("2027-05-27T09:00:00Z", now, "UTC")).toBe("May 27");
    expect(formatRelativeTime("2026-12-24T09:00:00Z", now, "UTC")).toBe("Dec 24, 2026");
  });

  it("follows the viewer's time zone", () => {
    // 02:00 UTC on June 3 is still June 2 in Toronto (UTC-4).
    expect(formatRelativeTime("2027-06-03T02:00:00Z", now, "UTC")).toBe("13 hours ago");
    expect(formatRelativeTime("2027-06-03T02:00:00Z", now, "America/Toronto")).toBe("Yesterday");
  });

  it("handles a daylight-saving change and bad input", () => {
    const dstNow = new Date("2028-03-13T16:00:00Z"); // Monday after the spring-forward Sunday
    expect(formatRelativeTime("2028-03-12T05:30:00Z", dstNow, "America/Toronto")).toBe("Yesterday");
    expect(formatRelativeTime("not a date", now, "UTC")).toBe("");
  });
});
