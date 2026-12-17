import { describe, expect, it } from "vitest";
import { buildOutboundEmail, headerSafeName, replyAddress, sendMessage, sendStatusLabel, SEND_LIMITS } from "./inquiry-send";

const base = {
  senderName: "Jordan Reyes",
  fromAddress: "outreach@kimsplanner.test",
  replyDomain: "reply.kimsplanner.test",
  replyToken: "abc123",
  vendorEmail: "hello@sweetlayers.example.com",
  subject: "Cake for June 15",
  body: "Hello,\n\nWe'd love a cake.\n\nThank you,\nJordan Reyes\n",
};

describe("buildOutboundEmail", () => {
  it("sends from the user via Kim's Planner, with a Reply-To carrying the token", () => {
    const email = buildOutboundEmail(base);
    expect(email.from).toBe(`"Jordan Reyes via Kim's Planner" <outreach@kimsplanner.test>`);
    expect(email.to).toBe("hello@sweetlayers.example.com");
    expect(email.replyTo).toBe("reply+abc123@reply.kimsplanner.test");
    expect(email.subject).toBe("Cake for June 15");
    expect(email.textBody).toBe(
      "Hello,\n\nWe'd love a cake.\n\nThank you,\nJordan Reyes\n\n—\nSent with Kim's Planner on behalf of Jordan Reyes. Reply to this email to answer them directly.",
    );
  });

  it("adds photo links when photos are too big to attach", () => {
    const email = buildOutboundEmail({ ...base, photoLinks: ["https://x.test/1", "https://x.test/2"] });
    expect(email.textBody).toContain("Inspiration photos (links work for 30 days):\nhttps://x.test/1\nhttps://x.test/2");
  });

  it("can't be used to inject headers", () => {
    const email = buildOutboundEmail({ ...base, senderName: 'Evil"\r\nBcc: x@y.z <a>', subject: "Hi\r\nBcc: x@y.z" });
    expect(email.from).toBe(`"Evil Bcc: x@y.z a via Kim's Planner" <outreach@kimsplanner.test>`);
    expect(email.subject).toBe("Hi Bcc: x@y.z");
  });

  it("works without a name", () => {
    const email = buildOutboundEmail({ ...base, senderName: "  " });
    expect(email.from).toBe(`"Kim's Planner" <outreach@kimsplanner.test>`);
    expect(email.textBody).toContain("Sent with Kim's Planner. Reply to this email to answer the sender directly.");
  });
});

describe("helpers", () => {
  it("builds reply addresses, safe names, labels and messages", () => {
    expect(replyAddress("t0k", "r.test")).toBe("reply+t0k@r.test");
    expect(headerSafeName("x".repeat(80))).toHaveLength(60);
    expect(sendStatusLabel("failed")).toBe("Failed");
    expect(SEND_LIMITS).toEqual({ vendorEmailsPerDay: 25, inquiriesPerHour: 5 });
    expect(sendMessage("send_limit_day")).toContain("25 vendors a day");
    expect(sendMessage("send_limit_hour")).toContain("5 inquiries an hour");
    expect(sendMessage("unknown")).toContain("Try again");
  });
});
