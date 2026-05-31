// ---------------------------------------------------------------------------
// One-time Gmail authorization. Run once: `bun run authorize`
//
// It opens a Google consent screen, you approve read-only Gmail access, and it
// saves GMAIL_REFRESH_TOKEN into your .env. After that the cron never needs a
// browser again.
//
// Prereqs (see SETUP.md):
//   - Gmail API enabled in your Google Cloud project
//   - An OAuth "Desktop app" client -> GMAIL_CLIENT_ID + GMAIL_CLIENT_SECRET in .env
//   - Your gmail address added as a Test user on the OAuth consent screen
// ---------------------------------------------------------------------------

import { google } from "googleapis";
import { join } from "path";

const PORT = 4571;
const REDIRECT_URI = `http://localhost:${PORT}`;
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

const clientId = Bun.env.GMAIL_CLIENT_ID;
const clientSecret = Bun.env.GMAIL_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error(
    "Missing GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET in .env.\n" +
      "Create an OAuth 'Desktop app' client in Google Cloud Console first (see SETUP.md)."
  );
  process.exit(1);
}

const oauth = new google.auth.OAuth2(clientId, clientSecret, REDIRECT_URI);

const authUrl = oauth.generateAuthUrl({
  access_type: "offline", // ask for a refresh token
  prompt: "consent", // force a refresh token even on re-auth
  scope: [SCOPE],
});

console.log("\n1. Open this URL in your browser and approve access:\n");
console.log(authUrl + "\n");
console.log(`2. Waiting for the redirect on ${REDIRECT_URI} ...\n`);

// Tiny local server to catch the ?code= redirect from Google.
const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const code = new URL(req.url).searchParams.get("code");
    if (!code) return new Response("Waiting for Google redirect...");

    try {
      const { tokens } = await oauth.getToken(code);
      const refreshToken = tokens.refresh_token;
      if (!refreshToken) {
        return new Response(
          "No refresh token returned. Revoke the app's access in your Google account and run `bun run authorize` again."
        );
      }
      await saveRefreshToken(refreshToken);
      console.log("Success! GMAIL_REFRESH_TOKEN saved to .env.\n");
      setTimeout(() => process.exit(0), 500);
      return new Response("Kane: Gmail authorized. You can close this tab.");
    } catch (err: any) {
      console.error("Token exchange failed:", err?.message || err);
      return new Response("Authorization failed — check the terminal.");
    }
  },
});

/** Write or replace GMAIL_REFRESH_TOKEN in .env. */
async function saveRefreshToken(token: string) {
  const envPath = join(import.meta.dir, "..", ".env");
  const file = Bun.file(envPath);
  let contents = (await file.exists()) ? await file.text() : "";

  const line = `GMAIL_REFRESH_TOKEN=${token}`;
  if (/^GMAIL_REFRESH_TOKEN=.*$/m.test(contents)) {
    contents = contents.replace(/^GMAIL_REFRESH_TOKEN=.*$/m, line);
  } else {
    contents = contents.replace(/\s*$/, "") + `\n${line}\n`;
  }
  await Bun.write(envPath, contents);
}

// Keep the process alive until the redirect is handled.
void server;
