import { describe, expect, it } from "vitest";
import { countdown, daysBetween, localDateString, utcDateString } from "./countdown";

describe("daysBetween", () => {
  it("counts whole calendar days between two dates", () => {
    expect(daysBetween("2028-06-01", "2028-06-15")).toBe(14);
    expect(daysBetween("2028-06-15", "2028-06-15")).toBe(0);
    expect(daysBetween("2028-06-15", "2028-06-12")).toBe(-3);
  });

  it("includes February 29 in leap years and not otherwise", () => {
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
    expect(daysBetween("2027-06-15", "2028-06-15")).toBe(366);
    expect(daysBetween("2028-06-15", "2029-06-15")).toBe(365);
  });

  it("is not thrown off by daylight saving changes", () => {
    // North American DST starts March 12 2028 and ends November 5 2028.
    expect(daysBetween("2028-03-11", "2028-03-13")).toBe(2);
    expect(daysBetween("2028-11-04", "2028-11-06")).toBe(2);
  });

  it("rejects invalid dates", () => {
    expect(() => daysBetween("2028-02-30", "2028-03-01")).toThrow();
    expect(() => daysBetween("June 15", "2028-03-01")).toThrow();
  });
});

describe("countdown", () => {
  it("shows days to go before the event", () => {
    expect(countdown("2028-06-15", "2028-01-25")).toEqual({ state: "upcoming", days: 142, label: "142 days to go" });
  });

  it("uses the singular for one day", () => {
    expect(countdown("2028-06-15", "2028-06-14")).toEqual({ state: "upcoming", days: 1, label: "1 day to go" });
    expect(countdown("2028-06-15", "2028-06-16")).toEqual({ state: "past", days: 1, label: "1 day ago" });
  });

  it("celebrates the day itself", () => {
    expect(countdown("2028-06-15", "2028-06-15")).toEqual({ state: "today", days: 0, label: "Today!" });
  });

  it("shows days ago after the event", () => {
    expect(countdown("2028-06-15", "2028-06-18")).toEqual({ state: "past", days: 3, label: "3 days ago" });
  });

  it("formats large numbers with separators", () => {
    expect(countdown("2031-06-15", "2028-06-15").label).toBe("1,095 days to go");
  });
});

describe("today's date in a time zone", () => {
  // 2028-06-15 at 03:30 UTC is still June 14 in Vancouver (UTC-7) but June 15 in Tokyo (UTC+9).
  const instant = new Date(Date.UTC(2028, 5, 15, 3, 30));

  it("utcDateString uses UTC", () => {
    expect(utcDateString(instant)).toBe("2028-06-15");
  });

  it("localDateString uses the given time zone", () => {
    expect(localDateString(instant, "America/Vancouver")).toBe("2028-06-14");
    expect(localDateString(instant, "Asia/Tokyo")).toBe("2028-06-15");
    expect(localDateString(instant, "Pacific/Kiritimati")).toBe("2028-06-15");
  });

  it("gives a different countdown on either side of the date line at the same moment", () => {
    expect(countdown("2028-06-15", localDateString(instant, "America/Vancouver")).label).toBe("1 day to go");
    expect(countdown("2028-06-15", localDateString(instant, "Asia/Tokyo")).label).toBe("Today!");
  });
});
