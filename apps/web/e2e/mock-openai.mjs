// A stand-in for the OpenAI Responses API, used by the browser tests so CI
// never calls the real AI. It writes a predictable email from the prompt,
// and fails when the notes contain MOCK_FAIL (to test "Try again").
import { createServer } from "node:http";

export const MOCK_OPENAI_PORT = 3999;
export const MOCK_OPENAI_KEY = "test-openai-key";

const pick = (text, label) => text.match(new RegExp(`^${label}: (.*)$`, "m"))?.[1] ?? null;

createServer((req, res) => {
  if (req.method === "GET") return res.end("ok");
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.url !== "/v1/responses" || req.headers.authorization !== `Bearer ${MOCK_OPENAI_KEY}`) return send(401, { error: "unauthorized" });
    const { input = "", text } = JSON.parse(raw || "{}");
    if (input.includes("MOCK_FAIL")) return send(500, { error: { message: "mock failure" } });

    // A hub reply (Slice 18b): uses what the client wants to say.
    if (text?.format?.name === "vendor_reply") {
      const wish = (input.split("What the client wants to say:\n")[1] ?? "").split("\n")[0];
      const reply = `Hello,\n\nThank you for your message. ${wish}\n\nThank you,\n${pick(input, "Sender name") ?? ""}`;
      return send(200, { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ reply }) }] }] });
    }

    const type = pick(input, "Event type") ?? "event";
    const date = pick(input, "Event date");
    const sender = pick(input, "Sender name") ?? "";
    const questions = (input.split("Questions:\n")[1] ?? "").trim();
    const email = {
      subject: `Inquiry about our ${type.toLowerCase()}${date ? ` on ${date}` : ""}`,
      body: `Hello,\n\nWe're planning a ${type.toLowerCase()}${date ? ` on ${date}` : ""} and would love to work with you.\n\n${questions}\n\nThank you,\n${sender}`,
    };
    send(200, {
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(email) }] }],
    });
  });
}).listen(MOCK_OPENAI_PORT);
