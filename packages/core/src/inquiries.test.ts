import { describe, expect, it } from "vitest";
import {
  INQUIRY_MAX_ATTACHMENT_BYTES,
  INQUIRY_STEPS,
  attachmentProblem,
  createInquiryMessage,
  draftToDetails,
  inquiryDraftSchema,
  inquiryStatusLabel,
  isAttachmentKind,
  prefillInquiryDetails,
  readInquiryDetails,
  suggestedQuestions,
  vendorEmailHref,
} from "./inquiries";
import { VENDOR_CATEGORIES } from "./vendors";

const form = (over: Partial<Record<string, unknown>> = {}) => ({
  eventType: "Wedding",
  eventDate: "2028-06-15",
  city: "Toronto",
  venue: "",
  guestCount: "120",
  budget: "",
  notes: "",
  questions: ["Are you available on our date?"],
  ...over,
});

describe("inquiries", () => {
  it("suggests the date question first, then three for every category", () => {
    for (const { value } of VENDOR_CATEGORIES) {
      const qs = suggestedQuestions(value);
      expect(qs[0]).toBe("Are you available on our date?");
      expect(qs).toHaveLength(4);
    }
    expect(suggestedQuestions("bakers")).toContain("Do you offer tastings?");
  });

  it("prefills details from the event, leaving an empty guest list blank", () => {
    const base = { eventType: "Wedding", eventDate: "2028-06-15", city: "Toronto", venue: null, budget: "CA$800.00" };
    expect(prefillInquiryDetails({ ...base, guestCount: 120 })).toEqual({ ...base, guestCount: 120 });
    expect(prefillInquiryDetails({ ...base, guestCount: 0 }).guestCount).toBeNull();
  });

  it("reads stored details defensively", () => {
    expect(readInquiryDetails({ eventType: "Shower", guestCount: 40, city: " ", extra: 1 })).toEqual({
      eventType: "Shower",
      eventDate: null,
      city: null,
      venue: null,
      guestCount: 40,
      budget: null,
    });
    expect(readInquiryDetails(null).eventType).toBe("");
    expect(readInquiryDetails({ guestCount: -3 }).guestCount).toBeNull();
    expect(readInquiryDetails({ guestCount: "12" }).guestCount).toBeNull();
  });

  it("validates the draft form", () => {
    const ok = inquiryDraftSchema.parse(form({ questions: ["  Do you deliver? ", "", "   "], venue: "  ", notes: " Sage green " }));
    expect(ok.questions).toEqual(["Do you deliver?"]);
    expect(ok.venue).toBeNull();
    expect(ok.guestCount).toBe(120);
    expect(ok.notes).toBe("Sage green");
    expect(draftToDetails(ok)).toEqual({ eventType: "Wedding", eventDate: "2028-06-15", city: "Toronto", venue: null, guestCount: 120, budget: null });

    expect(inquiryDraftSchema.parse(form({ eventDate: "", guestCount: "" }))).toMatchObject({ eventDate: null, guestCount: null });
    expect(inquiryDraftSchema.safeParse(form({ eventType: " " })).success).toBe(false);
    expect(inquiryDraftSchema.safeParse(form({ eventDate: "2028-02-30" })).success).toBe(false);
    expect(inquiryDraftSchema.safeParse(form({ guestCount: "12.5" })).success).toBe(false);
    expect(inquiryDraftSchema.safeParse(form({ guestCount: "10001" })).success).toBe(false);
    expect(inquiryDraftSchema.safeParse(form({ notes: "x".repeat(2001) })).success).toBe(false);
    expect(inquiryDraftSchema.safeParse(form({ questions: ["x".repeat(301)] })).success).toBe(false);
    expect(inquiryDraftSchema.safeParse(form({ questions: Array.from({ length: 11 }, () => "Q?") })).success).toBe(false);
    // Blank lines don't count toward the limit.
    expect(inquiryDraftSchema.safeParse(form({ questions: [...Array.from({ length: 10 }, () => "Q?"), ""] })).success).toBe(true);
  });

  it("checks files before upload", () => {
    expect(attachmentProblem({ type: "image/jpeg", size: 1000 }, 0)).toBeNull();
    expect(attachmentProblem({ type: "image/jpeg", size: INQUIRY_MAX_ATTACHMENT_BYTES }, 9)).toBeNull();
    expect(attachmentProblem({ type: "image/jpeg", size: INQUIRY_MAX_ATTACHMENT_BYTES + 1 }, 0)).toMatch(/5 MB/);
    expect(attachmentProblem({ type: "image/heic", size: 1000 }, 0)).toMatch(/JPG, PNG or WebP/);
    expect(attachmentProblem({ type: "image/png", size: 0 }, 0)).toMatch(/empty/);
    expect(attachmentProblem({ type: "image/png", size: 10 }, 10)).toMatch(/up to 10/);
  });

  it("labels statuses, kinds, steps and errors", () => {
    expect(inquiryStatusLabel("draft")).toBe("Draft");
    expect(INQUIRY_STEPS).toEqual(["Details", "Draft", "Review", "Sent"]);
    expect(isAttachmentKind("palette")).toBe(true);
    expect(isAttachmentKind("video")).toBe(false);
    expect(createInquiryMessage("inquiry_mixed_categories")).toMatch(/one category/);
    expect(createInquiryMessage("inquiry_vendor_count")).toMatch(/between 1 and 20/);
    expect(createInquiryMessage("inquiry_vendor_not_found")).toMatch(/can't be contacted/);
    expect(createInquiryMessage("inquiry_not_allowed")).toMatch(/Premium/);
    expect(createInquiryMessage(undefined)).toMatch(/try again/);
  });
});

describe("vendorEmailHref", () => {
  const base = {
    email: "hello@sweetlayers.example.com",
    vendorName: "Sweet Layers Bakery",
    category: "bakers" as const,
    eventType: "Wedding",
    eventDate: "2028-06-15",
    city: "Toronto",
    senderName: "Jordan Reyes",
  };
  // Core has no URL type (no DOM or Node types), so split the link by hand.
  const parts = (href: string) => {
    const [to = "", query = ""] = href.replace(/^mailto:/, "").split("?");
    const params = Object.fromEntries(query.split("&").map((p) => p.split("=").map(decodeURIComponent)));
    return { to, subject: params.subject ?? null, body: params.body ?? null };
  };

  it("writes a subject and message about the event", () => {
    const href = vendorEmailHref(base);
    expect(href).not.toContain("+");
    const { to, subject, body } = parts(href);
    expect(to).toBe("hello@sweetlayers.example.com");
    expect(subject).toBe("Inquiry about our wedding on June 15, 2028");
    expect(body).toBe(
      [
        "Hi Sweet Layers Bakery,",
        "",
        "We're planning our wedding on June 15, 2028 in Toronto and would love to know more about your services.",
        "",
        "A few questions:",
        "- Are you available on our date?",
        "- What would a cake for our guest count cost?",
        "- Do you offer tastings?",
        "- Is delivery and setup included?",
        "",
        "Thank you,",
        "Jordan Reyes",
      ].join("\n"),
    );
  });

  it("leaves out what isn't known", () => {
    const { subject, body } = parts(vendorEmailHref({ ...base, eventDate: null, city: null, senderName: " ", eventType: "BBQ & games" }));
    expect(subject).toBe("Inquiry about our BBQ & games");
    expect(body).toContain("We're planning our BBQ & games and would love");
    expect(body?.endsWith("Thank you,")).toBe(true);
  });

  it("is a plain email link without an event", () => {
    expect(vendorEmailHref({ ...base, eventType: null })).toBe("mailto:hello@sweetlayers.example.com");
  });
});
