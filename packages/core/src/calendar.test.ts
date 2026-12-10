import { describe, expect, it } from "vitest";
import { firstFieldErrors } from "./auth";
import {
  APPOINTMENT_KINDS,
  appointmentKindLabel,
  appointmentSchema,
  appointmentToRow,
  buildMonthGrid,
  buildWeek,
  calendarRange,
  dayOfWeek,
  formatDayLong,
  formatDayShort,
  formatMonthTitle,
  formatTime,
  formatWeekRange,
  isValidTimeZone,
  mergeCalendarItems,
  parseCalendarDate,
  parseCalendarView,
  shiftCalendarDate,
  startOfWeek,
  toTimeInput,
  upcomingItems,
} from "./calendar";

describe("buildMonthGrid", () => {
  it("handles months starting on every day of the week", () => {
    const startDays = new Set<number>();
    for (let year = 2026; year <= 2030; year++) {
      for (let month = 1; month <= 12; month++) {
        const weeks = buildMonthGrid(year, month);
        const days = weeks.flat();
        const prefix = `${year}-${String(month).padStart(2, "0")}-`;
        const inMonth = days.filter((d) => d.inMonth).map((d) => d.date);
        const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

        expect(weeks.length).toBeGreaterThanOrEqual(4);
        expect(weeks.length).toBeLessThanOrEqual(6);
        for (const week of weeks) {
          expect(week).toHaveLength(7);
          expect(dayOfWeek(week[0]!.date)).toBe(0); // rows start on Sunday
        }
        // Every day of the month, once, in order; nothing else is marked in-month.
        expect(inMonth).toEqual(Array.from({ length: daysInMonth }, (_, i) => `${prefix}${String(i + 1).padStart(2, "0")}`));
        // No row is made entirely of other months' days.
        for (const week of weeks) expect(week.some((d) => d.inMonth)).toBe(true);
        startDays.add(dayOfWeek(`${prefix}01`));
      }
    }
    expect([...startDays].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("uses 4, 5 or 6 rows as needed", () => {
    expect(buildMonthGrid(2026, 2)).toHaveLength(4); // Feb 2026: starts Sunday, 28 days
    expect(buildMonthGrid(2027, 6)).toHaveLength(5); // Jun 2027: starts Tuesday
    expect(buildMonthGrid(2026, 8)).toHaveLength(6); // Aug 2026: starts Saturday, 31 days
  });

  it("fills the gaps with days from the neighbouring months", () => {
    const weeks = buildMonthGrid(2027, 6);
    expect(weeks[0]!.slice(0, 3)).toEqual([
      { date: "2027-05-30", inMonth: false },
      { date: "2027-05-31", inMonth: false },
      { date: "2027-06-01", inMonth: true },
    ]);
    expect(weeks[4]![6]).toEqual({ date: "2027-07-03", inMonth: false });
  });

  it("crosses years and leap days", () => {
    const dec = buildMonthGrid(2027, 12).flat();
    expect(dec[dec.length - 1]!.date).toBe("2028-01-01");
    expect(buildMonthGrid(2028, 2).flat().filter((d) => d.inMonth)).toHaveLength(29);
  });

  it("rejects impossible months", () => {
    expect(() => buildMonthGrid(2027, 0)).toThrow();
    expect(() => buildMonthGrid(2027, 13)).toThrow();
  });
});

describe("weeks", () => {
  it("starts on the Sunday on or before the date", () => {
    expect(startOfWeek("2027-06-02")).toBe("2027-05-30");
    expect(startOfWeek("2027-05-30")).toBe("2027-05-30");
    expect(buildWeek("2028-01-01")).toEqual([
      "2027-12-26",
      "2027-12-27",
      "2027-12-28",
      "2027-12-29",
      "2027-12-30",
      "2027-12-31",
      "2028-01-01",
    ]);
  });

  it("has seven distinct days across daylight saving changes", () => {
    // US/Canada DST starts March 12, 2028 and ends November 5, 2028.
    for (const date of ["2028-03-12", "2028-03-14", "2028-11-05", "2028-11-08"]) {
      const week = buildWeek(date);
      expect(new Set(week).size).toBe(7);
      expect(week.map(dayOfWeek)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
    expect(buildWeek("2028-03-14")).toContain("2028-03-12");
    expect(buildWeek("2028-03-11")[6]).toBe("2028-03-11");
  });
});

describe("URL state and navigation", () => {
  it("reads the view and date, falling back safely", () => {
    expect(parseCalendarView("week")).toBe("week");
    expect(parseCalendarView("year")).toBe("month");
    expect(parseCalendarView(undefined)).toBe("month");
    expect(parseCalendarDate("2027-06-15", "2026-12-09")).toBe("2027-06-15");
    expect(parseCalendarDate("2027-02-30", "2026-12-09")).toBe("2026-12-09");
    expect(parseCalendarDate("2200-01-01", "2026-12-09")).toBe("2026-12-09");
    expect(parseCalendarDate(["2027-06-15"], "2026-12-09")).toBe("2026-12-09");
  });

  it("moves by month (keeping the day where it can) or by week", () => {
    expect(shiftCalendarDate("2027-01-31", "month", 1)).toBe("2027-02-28");
    expect(shiftCalendarDate("2027-01-15", "month", -1)).toBe("2026-12-15");
    expect(shiftCalendarDate("2027-12-29", "week", 1)).toBe("2028-01-05");
    expect(shiftCalendarDate("2028-03-15", "week", -1)).toBe("2028-03-08");
  });

  it("covers the whole grid or the whole week", () => {
    expect(calendarRange("month", "2027-06-15")).toEqual({ from: "2027-05-30", to: "2027-07-03" });
    expect(calendarRange("week", "2027-06-15")).toEqual({ from: "2027-06-13", to: "2027-06-19" });
  });
});

const appt = (id: string, starts_on: string, start_time: string | null = null) => ({ id, starts_on, start_time });
const task = (id: string, due_date: string | null, done = false, sort_order = 0) => ({ id, due_date, done, sort_order });

describe("mergeCalendarItems (CAL-1, CAL-2)", () => {
  it("puts appointments and dated tasks on their day, skipping undated tasks", () => {
    const byDay = mergeCalendarItems(
      [task("t1", "2027-06-03"), task("t2", null), task("t3", "2027-06-04", true)],
      [appt("a1", "2027-06-03", "14:30:00"), appt("a2", "2027-06-05")],
    );
    expect(Object.keys(byDay).sort()).toEqual(["2027-06-03", "2027-06-04", "2027-06-05"]);
    expect(byDay["2027-06-04"]).toEqual([{ type: "task", date: "2027-06-04", task: task("t3", "2027-06-04", true) }]);
  });

  it("orders a day: all-day appointments, then tasks, then timed appointments by time", () => {
    const byDay = mergeCalendarItems(
      [task("task", "2027-06-03")],
      [appt("late", "2027-06-03", "16:00:00"), appt("early", "2027-06-03", "09:15:00"), appt("allday", "2027-06-03")],
    );
    const ids = byDay["2027-06-03"]!.map((i) => (i.type === "task" ? i.task.id : i.appointment.id));
    expect(ids).toEqual(["allday", "task", "early", "late"]);
  });
});

describe("upcomingItems (DSH-4)", () => {
  const tasks = [
    task("overdue", "2027-06-01"),
    task("done", "2027-06-05", true),
    task("today-2", "2027-06-02", false, 2),
    task("today-1", "2027-06-02", false, 1),
    task("later", "2027-07-01"),
    task("undated", null),
  ];
  const appointments = [
    appt("past", "2027-06-01", "10:00:00"),
    appt("next-pm", "2027-06-02", "15:00:00"),
    appt("next-allday", "2027-06-02"),
    appt("soon", "2027-06-03", "09:00:00"),
  ];

  it("lists unfinished tasks and appointments from today, soonest first", () => {
    const up = upcomingItems("2027-06-02", tasks, appointments);
    expect(up.tasks.map((t) => t.id)).toEqual(["today-1", "today-2", "later"]);
    expect(up.appointments.map((a) => a.id)).toEqual(["next-allday", "next-pm", "soon"]);
  });

  it("stops at the limit", () => {
    const many = Array.from({ length: 8 }, (_, i) => appt(`a${i}`, `2027-06-1${i}`));
    expect(upcomingItems("2027-06-01", [], many).appointments.map((a) => a.id)).toEqual(["a0", "a1", "a2", "a3", "a4"]);
    expect(upcomingItems("2027-06-01", [], many, 2).appointments).toHaveLength(2);
  });
});

describe("formatting", () => {
  it("formats months, days, weeks and times without time-zone shifts", () => {
    expect(formatMonthTitle("2027-06-15")).toBe("June 2027");
    expect(formatDayLong("2027-06-03")).toBe("Thursday, June 3");
    expect(formatDayShort("2027-06-03")).toBe("Thu, Jun 3");
    expect(formatWeekRange("2027-06-15")).toBe("Jun 13 – 19, 2027");
    expect(formatWeekRange("2027-06-01")).toBe("May 30 – Jun 5, 2027");
    expect(formatWeekRange("2027-12-30")).toBe("Dec 26, 2027 – Jan 1, 2028");
    expect(formatTime("14:30")).toBe("2:30 PM");
    expect(formatTime("00:05:00")).toBe("12:05 AM");
    expect(toTimeInput("09:15:00")).toBe("09:15");
    expect(toTimeInput(null)).toBe("");
  });

  it("labels every appointment type", () => {
    expect(APPOINTMENT_KINDS.map(appointmentKindLabel)).toEqual([
      "Appointment",
      "Vendor consultation",
      "Dress fitting",
      "Hair appointment",
      "Deadline",
    ]);
  });
});

describe("appointmentSchema (CAL-3)", () => {
  const valid = {
    title: "  Cake tasting ",
    kind: "vendor_consultation",
    date: "2027-03-14",
    time: "14:30",
    timeZone: "America/Toronto",
    notes: " Bring the mood board ",
    savedVendorId: "3f2b8c1e-4d5a-4b6c-9e7f-1a2b3c4d5e6f",
  };

  it("trims and maps to database columns", () => {
    expect(appointmentToRow(appointmentSchema.parse(valid))).toEqual({
      title: "Cake tasting",
      kind: "vendor_consultation",
      starts_on: "2027-03-14",
      start_time: "14:30",
      time_zone: "America/Toronto",
      notes: "Bring the mood board",
      saved_vendor_id: "3f2b8c1e-4d5a-4b6c-9e7f-1a2b3c4d5e6f",
    });
  });

  it("treats empty optional fields as not set", () => {
    expect(appointmentSchema.parse({ ...valid, kind: "", time: "", notes: "", savedVendorId: "", timeZone: "" })).toMatchObject({
      kind: "appointment",
      time: null,
      notes: null,
      savedVendorId: null,
      timeZone: "UTC",
    });
    expect(appointmentSchema.parse({ ...valid, timeZone: "Mars/Olympus" }).timeZone).toBe("UTC");
  });

  it("explains what's wrong", () => {
    const result = appointmentSchema.safeParse({
      title: " ",
      kind: "party",
      date: "",
      time: "25:00",
      timeZone: "UTC",
      notes: "n".repeat(1001),
      savedVendorId: "not-a-vendor",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(firstFieldErrors(result.error)).toEqual({
        title: "Enter a title.",
        kind: "Choose a type.",
        date: "Choose a date.",
        time: "Enter a valid time.",
        notes: "Use 1,000 characters or fewer.",
        savedVendorId: "Choose a vendor from the list.",
      });
    }
    const badDate = appointmentSchema.safeParse({ ...valid, date: "2027-02-30" });
    expect(badDate.success).toBe(false);
  });

  it("recognises real time zones", () => {
    expect(isValidTimeZone("America/Vancouver")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Not/AZone")).toBe(false);
    expect(isValidTimeZone("America/Toronto; drop table")).toBe(false);
  });
});
