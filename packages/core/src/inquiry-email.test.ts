import { describe, expect, it } from "vitest";
import { AI_DAILY_LIMITS, aiLimitMessage, buildInquiryPrompt, emailDraftSchema, inquiryEmailMessage, inquiryStep } from "./inquiry-email";

const details = {
  eventType: "Wedding",
  eventDate: "2028-06-15",
  city: "Toronto",
  venue: "The Fermenting Cellar",
  guestCount: 120,
  budget: "CA$800.00",
};

describe("buildInquiryPrompt", () => {
  it("includes the event, notes, questions, attachments and sender (snapshot)", () => {
    const prompt = buildInquiryPrompt({
      category: "bakers",
      details,
      notes: "Three tiers, sage green flowers.",
      questions: ["Are you available on our date?", "  Do you deliver?  ", ""],
      photoCount: 2,
      paletteCount: 1,
      senderName: "Jordan Lee",
    });
    expect(prompt.input).toContain("Event type: Wedding");
    expect(prompt.input).toContain("Event date: Thursday, June 15, 2028");
    expect(prompt.input).toContain("1. Are you available on our date?\n2. Do you deliver?");
    expect(prompt.instructions).toContain("Include every question");
    expect(prompt).toMatchSnapshot();
  });

  it("leaves out what's missing and never invents a name", () => {
    const prompt = buildInquiryPrompt({
      category: "djs",
      details: { eventType: "Birthday party", eventDate: null, city: null, venue: null, guestCount: null, budget: null },
      notes: "  ",
      questions: [],
      photoCount: 0,
      paletteCount: 0,
      senderName: " ",
    });
    expect(prompt.input).not.toMatch(/Event date|City|Venue|Guest count|Budget|Attached/);
    expect(prompt.input).toContain("Notes from the client:\n(none)");
    expect(prompt.input).toContain("Questions:\n(none)");
    expect(prompt.instructions).toContain("to a DJ.");
    expect(prompt.instructions).toContain('the name "the client"');
  });

  it("counts one photo and one palette in the singular", () => {
    const prompt = buildInquiryPrompt({ category: "florists", details, notes: "", questions: ["Q?"], photoCount: 1, paletteCount: 1, senderName: "Sam" });
    expect(prompt.input).toContain("Attached: 1 inspiration photo and 1 colour palette");
  });
});

describe("emailDraftSchema", () => {
  it("trims, and needs a subject and a message within the limits", () => {
    expect(emailDraftSchema.parse({ subject: "  Cake  ", body: " Hello \n" })).toEqual({ subject: "Cake", body: "Hello" });
    expect(emailDraftSchema.safeParse({ subject: " ", body: "x" }).success).toBe(false);
    expect(emailDraftSchema.safeParse({ subject: "x", body: "" }).success).toBe(false);
    expect(emailDraftSchema.safeParse({ subject: "x".repeat(201), body: "x" }).success).toBe(false);
    expect(emailDraftSchema.safeParse({ subject: "x", body: "x".repeat(10001) }).success).toBe(false);
  });
});

describe("inquiryStep", () => {
  it("moves from Details to Draft to Review to Sent", () => {
    expect(inquiryStep("draft", false)).toBe(0);
    expect(inquiryStep("draft", true)).toBe(1);
    expect(inquiryStep("approved", true)).toBe(2);
    expect(inquiryStep("sending", true)).toBe(2);
    expect(inquiryStep("sent", true)).toBe(3);
  });
});

describe("messages", () => {
  it("states the daily limit and keeps a friendly fallback", () => {
    expect(AI_DAILY_LIMITS.inquiry_draft).toBe(20);
    expect(aiLimitMessage()).toContain("20 emails");
    expect(inquiryEmailMessage("ai_limit")).toBe(aiLimitMessage());
    expect(inquiryEmailMessage("anything else")).toContain("Try again");
  });
});
