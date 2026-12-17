// A stand-in for Resend's email API, used by the browser tests so CI never
// sends real email. It keeps what it "sent" for the tests to check
// (GET /sent?subject=…), and can fail the next send to one address
// (POST /fail-once {"to", "subject"}) to test Retry.
import { createServer } from "node:http";

const PORT = 3998;
const KEY = "test-resend-key";
const sent = [];
const failOnce = [];

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (req.method === "GET" && url.pathname === "/sent") {
    const subject = url.searchParams.get("subject") ?? "";
    return json(res, 200, sent.filter((e) => e.subject.includes(subject)));
  }
  if (req.method === "GET") return res.end("ok");
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    if (url.pathname === "/fail-once") {
      failOnce.push(body);
      return json(res, 200, { ok: true });
    }
    if (url.pathname !== "/emails" || req.headers.authorization !== `Bearer ${KEY}`) {
      return json(res, 401, { statusCode: 401, name: "missing_api_key", message: "Missing API key" });
    }
    const to = body.to?.[0];
    const i = failOnce.findIndex((f) => f.to === to && body.subject.includes(f.subject));
    if (i >= 0) {
      failOnce.splice(i, 1);
      return json(res, 422, { statusCode: 422, name: "validation_error", message: "Mock failure" });
    }
    const id = `mock-${sent.length + 1}-${Date.now()}`;
    sent.push({
      ...body,
      id,
      attachments: (body.attachments ?? []).map((a) => ({ filename: a.filename, content_type: a.content_type, bytes: Buffer.from(a.content, "base64").length })),
    });
    json(res, 200, { id });
  });
}).listen(PORT);
