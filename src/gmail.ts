// ---------------------------------------------------------------------------
// Gmail source: authenticate with OAuth2, search the inbox, and return each
// matching email as plain text + metadata. We only READ mail (readonly scope).
//
// Auth model: a normal @gmail.com account. You authorize once with
// `bun run authorize`, which saves a refresh token to .env. From then on the
// cron uses that token forever (no browser needed).
// ---------------------------------------------------------------------------

import { google } from "googleapis";
import type { Config } from "./config";

export interface EmailMessage {
  id: string; // Gmail message id — our stable dedup key
  receivedDate: string; // YYYY-MM-DD, when Gmail received it
  subject: string;
  from: string;
  body: string; // plain-text body (HTML stripped if needed)
}

/** Build an authenticated Gmail client from the stored refresh token. */
function gmailClient(cfg: Config["gmail"]) {
  const auth = new google.auth.OAuth2(cfg.clientId, cfg.clientSecret);
  auth.setCredentials({ refresh_token: cfg.refreshToken });
  return google.gmail({ version: "v1", auth });
}

/** Search Gmail and return matching messages as plain text. */
export async function fetchEmails(cfg: Config["gmail"]): Promise<EmailMessage[]> {
  const gmail = gmailClient(cfg);

  const list = await gmail.users.messages.list({
    userId: "me",
    q: cfg.searchQuery,
    maxResults: 100,
  });

  const ids = (list.data.messages || []).map((m) => m.id!).filter(Boolean);
  if (ids.length === 0) return [];

  const messages: EmailMessage[] = [];
  for (const id of ids) {
    const full = await gmail.users.messages.get({
      userId: "me",
      id,
      format: "full",
    });
    messages.push(parseMessage(id, full.data));
  }
  return messages;
}

/** Turn the raw Gmail API payload into our EmailMessage shape. */
function parseMessage(id: string, msg: any): EmailMessage {
  const headers: { name: string; value: string }[] = msg.payload?.headers || [];
  const header = (name: string) =>
    headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";

  // internalDate is epoch millis as a string
  const receivedDate = msg.internalDate
    ? new Date(Number(msg.internalDate)).toISOString().split("T")[0]!
    : new Date().toISOString().split("T")[0]!;

  return {
    id,
    receivedDate,
    subject: header("Subject"),
    from: header("From"),
    body: extractBody(msg.payload),
  };
}

/** Walk the MIME tree, preferring text/plain; fall back to stripped HTML. */
function extractBody(payload: any): string {
  if (!payload) return "";

  const plain = findPart(payload, "text/plain");
  if (plain) return decodeBase64Url(plain);

  const html = findPart(payload, "text/html");
  if (html) return stripHtml(decodeBase64Url(html));

  return "";
}

function findPart(payload: any, mimeType: string): string | null {
  if (payload.mimeType === mimeType && payload.body?.data) {
    return payload.body.data;
  }
  for (const part of payload.parts || []) {
    const found = findPart(part, mimeType);
    if (found) return found;
  }
  return null;
}

function decodeBase64Url(data: string): string {
  return Buffer.from(data, "base64url").toString("utf-8");
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}
