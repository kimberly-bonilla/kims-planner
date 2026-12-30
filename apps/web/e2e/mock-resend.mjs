// A stand-in for Resend's email API, used by the browser tests so CI never
// sends real email. It keeps what it "sent" for the tests to check
// (GET /sent?subject=…&to=…), and can fail the next send to one address
// (POST /fail-once {"to", "subject"}) to test Retry.
//
// It also plays a vendor replying (Slice 17): POST /inbound stores a received
// email, which the app then reads back like Resend's receiving API
// (GET /emails/receiving/:id, …/attachments, and the download links).
import { createServer } from "node:http";

const PORT = 3998;
const KEY = "test-resend-key";
const RECEIVING_KEY = "test-resend-receiving-key";
const sent = [];
const failOnce = [];
const inbound = new Map();

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (req.method === "GET" && url.pathname === "/sent") {
    const subject = url.searchParams.get("subject") ?? "";
    const to = url.searchParams.get("to");
    return json(res, 200, sent.filter((e) => e.subject.includes(subject) && (!to || e.to.includes(to))));
  }
  const download = url.pathname.match(/^\/download\/([^/]+)\/([^/]+)$/);
  if (req.method === "GET" && download) {
    const file = inbound.get(download[1])?.attachments.find((a) => a.id === download[2]);
    if (!file) return json(res, 404, { name: "not_found" });
    res.writeHead(200, { "Content-Type": file.content_type });
    return res.end(Buffer.from(file.content_base64, "base64"));
  }
  const receiving = url.pathname.match(/^\/emails\/receiving\/([^/]+)(\/attachments)?$/);
  if (req.method === "GET" && receiving) {
    if (req.headers.authorization !== `Bearer ${RECEIVING_KEY}`) return json(res, 401, { name: "restricted_api_key" });
    const email = inbound.get(receiving[1]);
    if (!email) return json(res, 404, { name: "not_found" });
    const files = email.attachments.map((a) => ({
      id: a.id,
      filename: a.filename,
      content_type: a.content_type,
      content_disposition: "attachment",
      content_id: null,
      size: Buffer.from(a.content_base64, "base64").length,
    }));
    if (receiving[2]) {
      const expires = new Date(Date.now() + 3600_000).toISOString();
      return json(res, 200, { object: "list", has_more: false, data: files.map((a) => ({ ...a, download_url: `http://localhost:${PORT}/download/${email.id}/${a.id}`, expires_at: expires })) });
    }
    const bare = email.from.replace(/^.*<([^>]+)>$/, "$1");
    return json(res, 200, {
      object: "email",
      id: email.id,
      from: bare,
      to: email.to,
      subject: email.subject,
      text: email.text ?? null,
      html: email.html ?? null,
      headers: { from: email.from },
      message_id: email.message_id ?? null,
      created_at: new Date().toISOString(),
      attachments: files,
    });
  }
  if (req.method === "GET") return res.end("ok");
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}");
    if (url.pathname === "/inbound") {
      inbound.set(body.id, { attachments: [], ...body });
      return json(res, 200, { ok: true });
    }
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
      idempotency_key: req.headers["idempotency-key"] ?? null,
      attachments: (body.attachments ?? []).map((a) => ({ filename: a.filename, content_type: a.content_type, bytes: Buffer.from(a.content, "base64").length })),
    });
    json(res, 200, { id });
  });
}).listen(PORT);
