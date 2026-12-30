import "server-only";
import {
  AI_DRAFT_MAX_OUTPUT_TOKENS,
  AI_EMAIL_JSON_SCHEMA,
  AI_REPLY_JSON_SCHEMA,
  aiReplySchema,
  emailDraftSchema,
  type EmailDraft,
} from "@kims-planner/core";

export type OpenAiSettings = { apiKey: string; model: string; baseUrl: string };

/**
 * OpenAI settings from the environment, or null until OPENAI_API_KEY and
 * OPENAI_MODEL are both set. While null, the builder lets users write the
 * email themselves. Server only: the key never reaches the browser.
 */
export function openAiSettings(): OpenAiSettings | null {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL;
  if (!apiKey || !model) return null;
  // Tests point this at a local stand-in; production uses OpenAI.
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  return { apiKey, model, baseUrl };
}

export class AiDraftError extends Error {}

/**
 * OpenAI's own reason, for the server log (e.g. "model_not_found: The model
 * `x` does not exist or you do not have access to it."). Left out for 401,
 * whose message quotes part of the key.
 */
async function errorReason(res: Response): Promise<string> {
  if (res.status === 401) return "";
  const body = (await res.json().catch(() => null)) as { error?: { code?: string | null; message?: string } } | null;
  const reason = [body?.error?.code, body?.error?.message].filter(Boolean).join(": ");
  return reason ? ` (${reason.slice(0, 300)})` : "";
}

type ResponsesOutput = {
  status?: string;
  output?: { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
};

type Prompt = { instructions: string; input: string };

/** Ask the model for JSON in the given shape (Responses API). Throws AiDraftError on any failure. */
async function askForJson(settings: OpenAiSettings, prompt: Prompt, name: string, schema: object): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${settings.baseUrl}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: settings.model,
        instructions: prompt.instructions,
        input: prompt.input,
        max_output_tokens: AI_DRAFT_MAX_OUTPUT_TOKENS,
        store: false,
        text: { format: { type: "json_schema", name, strict: true, schema } },
      }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });
  } catch (e) {
    throw new AiDraftError(`OpenAI request failed: ${(e as Error).name}`);
  }
  if (!res.ok) throw new AiDraftError(`OpenAI answered ${res.status}${await errorReason(res)}`);

  const data = (await res.json().catch(() => null)) as ResponsesOutput | null;
  if (!data || data.status !== "completed") throw new AiDraftError(`OpenAI response ${data?.status ?? "unreadable"}`);
  const text = data.output
    ?.flatMap((item) => (item.type === "message" ? (item.content ?? []) : []))
    .find((c) => c.type === "output_text")?.text;
  if (!text) throw new AiDraftError("OpenAI returned no text");

  try {
    return JSON.parse(text);
  } catch {
    throw new AiDraftError("OpenAI returned text that isn't JSON");
  }
}

/** One inquiry email, checked against the app's limits. */
export async function generateInquiryEmail(settings: OpenAiSettings, prompt: Prompt): Promise<EmailDraft> {
  const draft = emailDraftSchema.safeParse(await askForJson(settings, prompt, "inquiry_email", AI_EMAIL_JSON_SCHEMA));
  if (!draft.success) throw new AiDraftError("OpenAI returned an email outside the limits");
  return draft.data;
}

/** One reply to a vendor, checked against the app's limits. */
export async function generateHubReply(settings: OpenAiSettings, prompt: Prompt): Promise<string> {
  const reply = aiReplySchema.safeParse(await askForJson(settings, prompt, "vendor_reply", AI_REPLY_JSON_SCHEMA));
  if (!reply.success) throw new AiDraftError("OpenAI returned a reply outside the limits");
  return reply.data.reply;
}
