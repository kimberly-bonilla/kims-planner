import { describe, expect, it } from "vitest";
import { firstFieldErrors } from "./auth";
import {
  RSVP_STATUSES,
  countRsvps,
  filterGuests,
  guestSchema,
  guestToFormValues,
  guestToRow,
  rsvpLabel,
  sortGuestsByName,
} from "./guests";

const valid = { name: "  Amara Okafor ", email: " Amara@Example.COM ", phone: " (416) 555-0199 ", rsvpStatus: "", notes: "  Vegetarian " };

describe("guestSchema", () => {
  it("trims, lowercases email, and defaults RSVP to Pending (GST-3)", () => {
    expect(guestSchema.parse(valid)).toEqual({
      name: "Amara Okafor",
      email: "amara@example.com",
      phone: "(416) 555-0199",
      rsvpStatus: "pending",
      notes: "Vegetarian",
    });
  });

  it("only requires a name; empty optional fields become null", () => {
    expect(guestSchema.parse({ name: "Leo", email: "", phone: "", rsvpStatus: "attending", notes: "" })).toEqual({
      name: "Leo",
      email: null,
      phone: null,
      rsvpStatus: "attending",
      notes: null,
    });
  });

  it("reports friendly errors for each field", () => {
    const r = guestSchema.safeParse({ name: " ", email: "not-an-email", phone: "call me", rsvpStatus: "maybe", notes: "x".repeat(1001) });
    expect(r.success).toBe(false);
    if (r.success) return;
    expect(firstFieldErrors(r.error)).toEqual({
      name: "Enter the guest's name.",
      email: "Enter a valid email address.",
      phone: "Enter a valid phone number.",
      rsvpStatus: "Choose Attending, Declined or Pending.",
      notes: "Use 1,000 characters or fewer.",
    });
  });

  it.each(["+1 416 555 0199", "416.555.0199", "(416) 555-0199 x12", "+44 20 7946 0958"])("accepts the phone %s", (phone) => {
    expect(guestSchema.safeParse({ ...valid, phone }).success).toBe(true);
  });

  it.each(["555", "phone", "12-34"])("rejects the phone %s", (phone) => {
    expect(guestSchema.safeParse({ ...valid, phone }).success).toBe(false);
  });
});

describe("countRsvps (GST-4, DSH-2)", () => {
  it("counts each status and the total invited", () => {
    const guests = [
      { rsvp_status: "attending" },
      { rsvp_status: "attending" },
      { rsvp_status: "declined" },
      { rsvp_status: "pending" },
      { rsvp_status: "pending" },
      { rsvp_status: "pending" },
    ] as const;
    expect(countRsvps(guests)).toEqual({ invited: 6, attending: 2, declined: 1, pending: 3 });
  });

  it("is all zeros for an empty list", () => {
    expect(countRsvps([])).toEqual({ invited: 0, attending: 0, declined: 0, pending: 0 });
  });
});

describe("filterGuests", () => {
  const guests = [
    { name: "Amélie Tremblay", email: "amelie@example.com" },
    { name: "Ben Carter", email: null },
    { name: "Chloé Nguyen", email: "chloe@sample.org" },
  ];

  it("matches names ignoring case and accents", () => {
    expect(filterGuests(guests, "AMELIE").map((g) => g.name)).toEqual(["Amélie Tremblay"]);
    expect(filterGuests(guests, "chloe").map((g) => g.name)).toEqual(["Chloé Nguyen"]);
  });

  it("matches email addresses", () => {
    expect(filterGuests(guests, "sample.org").map((g) => g.name)).toEqual(["Chloé Nguyen"]);
  });

  it("returns everyone for an empty or blank query", () => {
    expect(filterGuests(guests, "  ")).toHaveLength(3);
  });
});

describe("sortGuestsByName", () => {
  it("sorts alphabetically, ignoring case and accents, without mutating the input", () => {
    const input = [{ name: "zoe" }, { name: "Émile" }, { name: "adam" }];
    expect(sortGuestsByName(input).map((g) => g.name)).toEqual(["adam", "Émile", "zoe"]);
    expect(input.map((g) => g.name)).toEqual(["zoe", "Émile", "adam"]);
  });
});

describe("labels and mapping", () => {
  it("labels every status", () => {
    expect(RSVP_STATUSES.map((s) => rsvpLabel(s))).toEqual(["Attending", "Declined", "Pending"]);
  });

  it("maps between form values and database columns", () => {
    const row = guestToRow(guestSchema.parse(valid));
    expect(row).toEqual({
      name: "Amara Okafor",
      email: "amara@example.com",
      phone: "(416) 555-0199",
      rsvp_status: "pending",
      notes: "Vegetarian",
    });
    expect(guestToFormValues({ ...row, email: null, notes: null })).toEqual({
      name: "Amara Okafor",
      email: "",
      phone: "(416) 555-0199",
      rsvpStatus: "pending",
      notes: "",
    });
  });
});
