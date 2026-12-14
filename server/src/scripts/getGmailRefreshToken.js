/**
 * Generate a new Gmail refresh token (GOOGLE_REFRESH_TOKEN).
 *
 *   npm run email:token
 *
 * One-time setup in Google Cloud Console (https://console.cloud.google.com):
 *   1. APIs & Services > Library          -> enable "Gmail API"
 *   2. OAuth consent screen               -> set Publishing status to "In production"
 *      (in "Testing" mode Google expires refresh tokens after 7 days - the usual reason
 *       verification emails suddenly stop)
 *   3. Credentials > your OAuth client (type: Web application)
 *      -> add this Authorized redirect URI:  http://localhost:53682/oauth2callback
 *
 * Then run the command, open the printed link, sign in as the Gmail account that should
 * send the emails (GMAIL_USER) and approve "Send email on your behalf".
 * The new token is printed in the terminal - paste it into server/.env (and into the
 * environment variables of your hosting provider) as GOOGLE_REFRESH_TOKEN.
 */
require("dotenv").config();
const http = require("http");
const { google } = require("googleapis");

const PORT = Number(process.env.OAUTH_PORT) || 53682;
const REDIRECT_URI = `http://localhost:${PORT}/oauth2callback`;
const SCOPES = ["https://www.googleapis.com/auth/gmail.send"];
const TIMEOUT_MS = 5 * 60 * 1000;

const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();

if (!clientId || !clientSecret || /^your[_-]/i.test(clientId) || /^your[_-]/i.test(clientSecret)) {
    console.error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set in server/.env first.");
    process.exit(1);
}

const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, REDIRECT_URI);

const authOptions = {
    access_type: "offline",
    prompt: "consent", // forces Google to return a refresh token every time
    scope: SCOPES
};
const hint = (process.env.GMAIL_USER || "").trim();
if (hint && !/^your[_-]/i.test(hint)) authOptions.login_hint = hint;

const authUrl = oauth2Client.generateAuthUrl(authOptions);

const page = (title, body) =>
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;text-align:center">` +
    `<h2>${title}</h2><p>${body}</p></body>`;

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (url.pathname !== "/oauth2callback") {
        res.writeHead(404).end("Not found");
        return;
    }

    const error = url.searchParams.get("error");
    const code = url.searchParams.get("code");

    if (error || !code) {
        res.writeHead(400, { "Content-Type": "text/html" }).end(page("Authorization failed", "Return to the terminal for details."));
        console.error(`\nAuthorization failed: ${error || "no code returned"}`);
        shutdown(1);
        return;
    }

    try {
        const { tokens } = await oauth2Client.getToken(code);
        if (!tokens.refresh_token) {
            throw new Error(
                "Google did not return a refresh token. Remove this app at https://myaccount.google.com/permissions and run the command again."
            );
        }
        res.writeHead(200, { "Content-Type": "text/html" }).end(page("All set", "You can close this tab and return to the terminal."));

        console.log("\n==================== SUCCESS ====================");
        console.log("Put this in server/.env (and in your hosting provider's environment variables):\n");
        console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token}\n`);
        console.log("Then verify it with:  npm run email:test");
        console.log("=================================================\n");
        shutdown(0);
    } catch (err) {
        res.writeHead(500, { "Content-Type": "text/html" }).end(page("Could not get a token", "Return to the terminal for details."));
        console.error(`\nToken exchange failed: ${err.message}`);
        shutdown(1);
    }
});

const timer = setTimeout(() => {
    console.error("\nTimed out waiting for authorization.");
    shutdown(1);
}, TIMEOUT_MS);

function shutdown(code) {
    clearTimeout(timer);
    server.close(() => process.exit(code));
    setTimeout(() => process.exit(code), 500).unref();
}

server.listen(PORT, "127.0.0.1", () => {
    console.log("\n1) Make sure this redirect URI is registered on your OAuth client:");
    console.log(`   ${REDIRECT_URI}\n`);
    console.log("2) Open this link in your browser and approve access:\n");
    console.log(authUrl + "\n");
    console.log("Waiting for authorization (5 minutes)...");
});

server.on("error", (err) => {
    console.error(`Could not start the local callback server on port ${PORT}: ${err.message}`);
    process.exit(1);
});
