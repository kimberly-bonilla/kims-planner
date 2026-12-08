import { describe, expect, it } from "vitest";
import { firstFieldErrors } from "./auth";
import {
  STARTER_TASKS,
  addDays,
  addMonths,
  buildStarterTasks,
  countTasks,
  filterTasks,
  formatDueDate,
  isOverdue,
  parseTaskFilter,
  sortTasks,
  starterDueDate,
  taskFilterLabel,
  taskSchema,
  taskToRow,
} from "./checklist";

describe("addMonths", () => {
  it("moves whole months, across years", () => {
    expect(addMonths("2028-06-15", -12)).toBe("2027-06-15");
    expect(addMonths("2028-02-10", -3)).toBe("2027-11-10");
    expect(addMonths("2027-11-10", 3)).toBe("2028-02-10");
  });

  it("snaps to the last day of shorter months, including leap years", () => {
    expect(addMonths("2028-03-31", -1)).toBe("2028-02-29"); // 2028 is a leap year
    expect(addMonths("2027-03-31", -1)).toBe("2027-02-28");
    expect(addMonths("2028-05-31", -1)).toBe("2028-04-30");
    expect(addMonths("2029-02-28", -12)).toBe("2028-02-28");
    expect(addMonths("2028-02-29", -12)).toBe("2027-02-28");
  });

  it("rejects anything that isn't a calendar date", () => {
    expect(() => addMonths("2028-13-01", 1)).toThrow();
    expect(() => addMonths("June 15", 1)).toThrow();
  });
});

describe("addDays", () => {
  it("moves by calendar days across months, years and leap days", () => {
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2028-01-03", -7)).toBe("2027-12-27");
    expect(addDays("2028-06-15", 21)).toBe("2028-07-06");
  });

  it("isn't shifted by daylight saving changes", () => {
    // March 12, 2028 is the US spring-forward date; the maths is in UTC so no day is lost.
    expect(addDays("2028-03-13", -1)).toBe("2028-03-12");
    expect(addDays("2028-11-06", -1)).toBe("2028-11-05");
  });
});

describe("starter checklist (CHK-1)", () => {
  it("has about 30 tasks with unique titles", () => {
    expect(STARTER_TASKS.length).toBeGreaterThanOrEqual(25);
    expect(STARTER_TASKS.length).toBeLessThanOrEqual(40);
    expect(new Set(STARTER_TASKS.map((t) => t.title)).size).toBe(STARTER_TASKS.length);
    for (const t of STARTER_TASKS) expect(t.title.length).toBeLessThanOrEqual(200);
  });

  it("includes the wedding dress, which users can rename for other events", () => {
    expect(STARTER_TASKS.some((t) => t.title.includes("wedding dress"))).toBe(true);
  });

  it("counts due dates back from the event date", () => {
    expect(starterDueDate("2028-06-15", { amount: 12, unit: "month" })).toBe("2027-06-15");
    expect(starterDueDate("2028-06-15", { amount: 8, unit: "week" })).toBe("2028-04-20");
    expect(starterDueDate("2028-06-15", { amount: 3, unit: "day" })).toBe("2028-06-12");
    expect(starterDueDate("2028-06-15", { amount: 3, unit: "week", after: true })).toBe("2028-07-06");
  });

  it("builds rows in order, each with a due date and a sort position", () => {
    const rows = buildStarterTasks("2028-06-15");
    expect(rows).toHaveLength(STARTER_TASKS.length);
    expect(rows[0]).toEqual({ title: "Set your overall budget", due_date: "2027-06-15", sort_order: 1 });
    expect(rows.map((r) => r.sort_order)).toEqual(rows.map((_, i) => i + 1));
    // The list is written in the order things are due, so due dates never go backwards.
    const dates = rows.map((r) => r.due_date);
    expect([...dates].sort()).toEqual(dates);
    // Only the thank-you cards come after the event.
    expect(rows.filter((r) => r.due_date > "2028-06-15").map((r) => r.title)).toEqual(["Send thank-you cards"]);
  });

  it("works for an event at the end of a month in a leap year", () => {
    const rows = buildStarterTasks("2029-02-28");
    expect(rows.find((r) => r.title === "Set your overall budget")?.due_date).toBe("2028-02-28");
  });
});

describe("taskSchema", () => {
  it("trims the title and keeps an optional due date", () => {
    expect(taskSchema.parse({ title: "  Book the venue ", dueDate: "2028-01-10" })).toEqual({
      title: "Book the venue",
      dueDate: "2028-01-10",
    });
    expect(taskSchema.parse({ title: "Call Grandma", dueDate: "" })).toEqual({ title: "Call Grandma", dueDate: null });
  });

  it("explains what's wrong", () => {
    const result = taskSchema.safeParse({ title: "  ", dueDate: "2028-02-30" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(firstFieldErrors(result.error)).toEqual({ title: "Enter a task.", dueDate: "Enter a valid date." });
    }
    const far = taskSchema.safeParse({ title: "x".repeat(201), dueDate: "2101-01-01" });
    expect(far.success).toBe(false);
    if (!far.success) {
      expect(firstFieldErrors(far.error)).toEqual({
        title: "Use 200 characters or fewer.",
        dueDate: "Choose a date between 2000 and 2100.",
      });
    }
  });

  it("maps to database columns", () => {
    expect(taskToRow({ title: "Book the venue", dueDate: null })).toEqual({ title: "Book the venue", due_date: null });
  });
});

const task = (over: Partial<{ done: boolean; due_date: string | null; sort_order: number; created_at: string; id: string }>) => ({
  id: "x",
  done: false,
  due_date: null,
  sort_order: 0,
  created_at: "2026-12-01T00:00:00Z",
  ...over,
});

describe("sortTasks", () => {
  it("orders by due date with undated tasks last, then starter order, then oldest first", () => {
    const sorted = sortTasks([
      task({ id: "undated-new", created_at: "2026-12-05T00:00:00Z" }),
      task({ id: "late", due_date: "2028-05-01" }),
      task({ id: "undated-old", created_at: "2026-12-02T00:00:00Z" }),
      task({ id: "early-2", due_date: "2027-06-15", sort_order: 2 }),
      task({ id: "early-1", due_date: "2027-06-15", sort_order: 1 }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["early-1", "early-2", "late", "undated-old", "undated-new"]);
  });

  it("leaves done tasks where they are", () => {
    const sorted = sortTasks([task({ id: "b", due_date: "2028-02-01" }), task({ id: "a", due_date: "2028-01-01", done: true })]);
    expect(sorted.map((t) => t.id)).toEqual(["a", "b"]);
  });
});

describe("isOverdue", () => {
  it("is only true for unfinished tasks due before today", () => {
    expect(isOverdue({ done: false, due_date: "2028-01-09" }, "2028-01-10")).toBe(true);
    expect(isOverdue({ done: false, due_date: "2028-01-10" }, "2028-01-10")).toBe(false); // due today
    expect(isOverdue({ done: true, due_date: "2028-01-01" }, "2028-01-10")).toBe(false);
    expect(isOverdue({ done: false, due_date: null }, "2028-01-10")).toBe(false);
  });
});

describe("filters and progress (CHK-2)", () => {
  const tasks = [task({ id: "1", done: true }), task({ id: "2" }), task({ id: "3" })];

  it("filters by All, To do and Done", () => {
    expect(filterTasks(tasks, "all")).toHaveLength(3);
    expect(filterTasks(tasks, "todo").map((t) => t.id)).toEqual(["2", "3"]);
    expect(filterTasks(tasks, "done").map((t) => t.id)).toEqual(["1"]);
    expect(taskFilterLabel("todo")).toBe("To do");
  });

  it("reads the filter from the URL, defaulting to All", () => {
    expect(parseTaskFilter("done")).toBe("done");
    expect(parseTaskFilter("everything")).toBe("all");
    expect(parseTaskFilter(undefined)).toBe("all");
    expect(parseTaskFilter(["done"])).toBe("all");
  });

  it("counts progress, rounding down so 100% means finished", () => {
    expect(countTasks(tasks)).toEqual({ total: 3, done: 1, todo: 2, percent: 33 });
    expect(countTasks([])).toEqual({ total: 0, done: 0, todo: 0, percent: 0 });
    const almost = Array.from({ length: 200 }, (_, i) => ({ done: i > 0 }));
    expect(countTasks(almost).percent).toBe(99);
  });
});

describe("formatDueDate", () => {
  it("formats calendar dates without a time-zone shift", () => {
    expect(formatDueDate("2028-03-03")).toBe("Mar 3, 2028");
    expect(formatDueDate("2027-12-31")).toBe("Dec 31, 2027");
  });
});
