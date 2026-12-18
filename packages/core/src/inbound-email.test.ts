import { describe, expect, it } from "vitest";
import {
  buildReplyNotificationEmail,
  extractReplyText,
  findReplyToken,
  htmlToText,
  parseEmailAddress,
  parseReplyToken,
  safeFilename,
} from "./inbound-email";

const TOKEN = "0f9e8d7c6b5a49382716a5b4c3d2e1f0";

describe("reply addresses", () => {
  it("finds the token in our reply address only", () => {
    expect(parseReplyToken(`reply+${TOKEN}@reply.kimsplanner.com`, "reply.kimsplanner.com")).toBe(TOKEN);
    expect(parseReplyToken(`Kim <REPLY+${TOKEN.toUpperCase()}@Reply.KimsPlanner.com>`, "reply.kimsplanner.com")).toBe(TOKEN);
    expect(parseReplyToken(`reply+${TOKEN}@evil.example.com`, "reply.kimsplanner.com")).toBeNull();
    expect(parseReplyToken(`reply+${TOKEN}@sub.reply.kimsplanner.com`, "reply.kimsplanner.com")).toBeNull();
    expect(parseReplyToken("reply+short@reply.kimsplanner.com", "reply.kimsplanner.com")).toBeNull();
    expect(parseReplyToken("hello@reply.kimsplanner.com", "reply.kimsplanner.com")).toBeNull();
    expect(findReplyToken(["other@example.com", `reply+${TOKEN}@reply.kimsplanner.com`], "reply.kimsplanner.com")).toBe(TOKEN);
    expect(findReplyToken([], "reply.kimsplanner.com")).toBeNull();
  });

  it("parses names and addresses", () => {
    expect(parseEmailAddress('"Sweet Layers" <Hello@SweetLayers.example.com>')).toEqual({ name: "Sweet Layers", email: "hello@sweetlayers.example.com" });
    expect(parseEmailAddress("hello@example.com")).toEqual({ name: null, email: "hello@example.com" });
    expect(parseEmailAddress("<hello@example.com>")).toEqual({ name: null, email: "hello@example.com" });
  });
});

describe("extractReplyText", () => {
  it("removes Gmail's quoted history, even when the header wraps", () => {
    const gmail = [
      "Hi Jordan,",
      "",
      "Yes, June 15 works. A three-tier cake starts at $650.",
      "",
      "Maria",
      "",
      "On Tue, Dec 16, 2026 at 3:42 PM Jordan Reyes via Kim's Planner <",
      "outreach@kimsplanner.com> wrote:",
      "",
      "> Hello Sweet Layers,",
      "> We'd love a three-tier cake.",
    ].join("\r\n");
    expect(extractReplyText(gmail)).toBe("Hi Jordan,\n\nYes, June 15 works. A three-tier cake starts at $650.\n\nMaria");
  });

  it("removes Outlook's quoted history", () => {
    const outlook = [
      "Thanks Jordan, we're available.",
      "",
      "________________________________",
      "From: Jordan Reyes via Kim's Planner <outreach@kimsplanner.com>",
      "Sent: Tuesday, December 16, 2026 3:42 PM",
      "To: Sugar & Lace <orders@sugarandlace.example.com>",
      "Subject: Cake for June 15",
      "",
      "Hello Sugar & Lace,",
    ].join("\n");
    expect(extractReplyText(outlook)).toBe("Thanks Jordan, we're available.");
    const outlookHeaders = ["Sounds great!", "", "From: Jordan <outreach@kimsplanner.com>", "Date: Tue, 16 Dec 2026", "Subject: Cake", "Hello"].join("\n");
    expect(extractReplyText(outlookHeaders)).toBe("Sounds great!");
    expect(extractReplyText("Booked.\n\n-----Original Message-----\nFrom: Jordan")).toBe("Booked.");
  });

  it("removes Apple Mail's quoted history", () => {
    const apple = [
      "We'd be happy to help!",
      "",
      "Sent from my iPhone",
      "",
      "> On Dec 16, 2026, at 3:42 PM, Jordan Reyes via Kim's Planner <outreach@kimsplanner.com> wrote:",
      ">",
      "> Hello,",
    ].join("\n");
    expect(extractReplyText(apple)).toBe("We'd be happy to help!\n\nSent from my iPhone");
    const appleUnquoted = ["Yes!", "", "On Dec 16, 2026, at 3:42 PM, Jordan <outreach@kimsplanner.com> wrote:", "", "> Hello"].join("\n");
    expect(extractReplyText(appleUnquoted)).toBe("Yes!");
  });

  it("keeps answers written between quoted lines, and never returns nothing", () => {
    const inline = ["> Are you free on June 15?", "Yes we are.", "> What does a three-tier cake cost?", "From $650.", "", "> Thanks"].join("\n");
    expect(extractReplyText(inline)).toBe("> Are you free on June 15?\nYes we are.\n> What does a three-tier cake cost?\nFrom $650.");
    expect(extractReplyText("> only quoted")).toBe("> only quoted");
    expect(extractReplyText("On my way to the bakery, I wrote down your order.")).toBe("On my way to the bakery, I wrote down your order.");
  });
});

describe("htmlToText", () => {
  it("turns an HTML reply into text, then the quote can be removed", () => {
    const html =
      '<html><head><style>p{color:red}</style></head><body><div dir="ltr">Hi Jordan,<br><br>We&#39;re free &amp; happy to help.<ul><li>Tasting: $40</li></ul></div>' +
      '<div class="gmail_quote"><div>On Tue, Dec 16, 2026 at 3:42 PM Jordan &lt;outreach@kimsplanner.com&gt; wrote:<br></div><blockquote>Hello</blockquote></div></body></html>';
    const text = htmlToText(html);
    expect(text).not.toContain("color:red");
    expect(extractReplyText(text)).toBe("Hi Jordan,\n\nWe're free & happy to help.\n- Tasting: $40");
  });
});

describe("files and notifications", () => {
  it("makes file names safe", () => {
    expect(safeFilename("../../etc/passwd")).toBe("passwd");
    expect(safeFilename("Menu 2027 (final).pdf")).toBe("Menu 2027 _final_.pdf");
    expect(safeFilename("Gâteau-prix.pdf")).toBe("Gâteau-prix.pdf");
    expect(safeFilename(".hidden")).toBe("hidden");
    expect(safeFilename("")).toBe("attachment");
  });

  it("builds the notification email", () => {
    const email = buildReplyNotificationEmail({
      vendorName: "Sweet Layers\nBakery",
      eventName: "Our Wedding",
      replyText: "Yes,\n\nJune 15 works.",
      link: "https://www.kimsplanner.com/app/events/e1/hub",
    });
    expect(email.subject).toBe("Sweet Layers Bakery replied to your inquiry");
    expect(email.text).toContain("Sweet Layers Bakery replied to your inquiry for Our Wedding.");
    expect(email.text).toContain("“Yes, June 15 works.”");
    expect(email.text).toContain("https://www.kimsplanner.com/app/events/e1/hub");
    expect(buildReplyNotificationEmail({ vendorName: "V", eventName: "E", replyText: "x".repeat(400), link: "l" }).text).toContain("x".repeat(300) + "…");
  });
});
