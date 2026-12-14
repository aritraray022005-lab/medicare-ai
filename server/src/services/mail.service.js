/**
 * Mail service
 * =============
 * Single place that knows how to deliver an email.
 *
 * Providers (tried in this order when EMAIL_PROVIDER=auto, the default):
 *   1. gmail_api - Gmail REST API over HTTPS using an OAuth2 refresh token.
 *                  Works on hosts that block outbound SMTP (Render, Railway, ...).
 *                  Needs: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
 *                         GOOGLE_REFRESH_TOKEN, GMAIL_USER
 *   2. smtp      - Any SMTP server (optional fallback).
 *                  Needs either SMTP_HOST + SMTP_USER + SMTP_PASS
 *                  or GMAIL_USER + GMAIL_APP_PASSWORD (smtp.gmail.com).
 *
 * Every failure is converted into a MailError that carries a stable `code`
 * and a human readable `hint`, so a broken setup is diagnosed in the server
 * log instead of being silently swallowed.
 */

const nodemailer = require("nodemailer");
const { google } = require("googleapis");

// -----------------------------------------------------------------------------
// Errors
// -----------------------------------------------------------------------------

const ERROR_CODES = Object.freeze({
    NOT_CONFIGURED: "EMAIL_NOT_CONFIGURED",
    INVALID_RECIPIENT: "EMAIL_INVALID_RECIPIENT",
    AUTH_EXPIRED: "EMAIL_AUTH_EXPIRED",
    AUTH_INVALID_CLIENT: "EMAIL_AUTH_INVALID_CLIENT",
    AUTH_SCOPE: "EMAIL_AUTH_SCOPE",
    API_DISABLED: "EMAIL_API_DISABLED",
    RATE_LIMITED: "EMAIL_RATE_LIMITED",
    TRANSIENT: "EMAIL_TRANSIENT",
    SMTP_AUTH: "EMAIL_SMTP_AUTH",
    FAILED: "EMAIL_DELIVERY_FAILED"
});

class MailError extends Error {
    constructor(message, { code = ERROR_CODES.FAILED, hint = "", provider = null, retryable = false, cause } = {}) {
        super(message);
        this.name = "MailError";
        this.code = code;
        this.hint = hint;
        this.provider = provider;
        this.retryable = retryable;
        if (cause) this.cause = cause;
    }
}

// -----------------------------------------------------------------------------
// Configuration helpers
// -----------------------------------------------------------------------------

/** Trim, strip wrapping quotes and treat `your_*` placeholders as "not set". */
const readEnv = (name) => {
    const raw = process.env[name];
    if (raw === undefined || raw === null) return "";
    const value = String(raw).trim().replace(/^["']|["']$/g, "").trim();
    if (!value || /^your[_-]/i.test(value)) return "";
    return value;
};

const getGmailApiConfig = () => {
    const cfg = {
        clientId: readEnv("GOOGLE_CLIENT_ID"),
        clientSecret: readEnv("GOOGLE_CLIENT_SECRET"),
        refreshToken: readEnv("GOOGLE_REFRESH_TOKEN"),
        user: readEnv("GMAIL_USER")
    };
    const labels = {
        clientId: "GOOGLE_CLIENT_ID",
        clientSecret: "GOOGLE_CLIENT_SECRET",
        refreshToken: "GOOGLE_REFRESH_TOKEN",
        user: "GMAIL_USER"
    };
    const missing = Object.keys(labels).filter((k) => !cfg[k]).map((k) => labels[k]);
    return { ...cfg, missing, configured: missing.length === 0 };
};

const getSmtpConfig = () => {
    const host = readEnv("SMTP_HOST");
    const user = readEnv("SMTP_USER") || readEnv("GMAIL_USER");
    const pass = readEnv("SMTP_PASS") || readEnv("GMAIL_APP_PASSWORD");

    if (host) {
        const port = Number(readEnv("SMTP_PORT")) || 587;
        const secure = readEnv("SMTP_SECURE")
            ? readEnv("SMTP_SECURE").toLowerCase() === "true"
            : port === 465;
        return { configured: Boolean(user && pass), host, port, secure, user, pass, missing: [!user && "SMTP_USER", !pass && "SMTP_PASS"].filter(Boolean) };
    }

    // Gmail + App Password shortcut
    if (readEnv("GMAIL_APP_PASSWORD") && readEnv("GMAIL_USER")) {
        return { configured: true, host: "smtp.gmail.com", port: 465, secure: true, user: readEnv("GMAIL_USER"), pass: readEnv("GMAIL_APP_PASSWORD"), missing: [] };
    }

    return { configured: false, missing: ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"] };
};

const getFromAddress = () => {
    const name = readEnv("EMAIL_FROM_NAME") || "MEDCARE AI";
    const address = readEnv("EMAIL_FROM") || readEnv("GMAIL_USER") || readEnv("SMTP_USER");
    return address ? `${name} <${address}>` : name;
};

/** Which providers should be used, in order. */
const resolveProviderOrder = () => {
    const mode = (readEnv("EMAIL_PROVIDER") || "auto").toLowerCase();
    if (mode === "gmail_api" || mode === "gmail") return ["gmail_api"];
    if (mode === "smtp") return ["smtp"];
    return ["gmail_api", "smtp"];
};

const getMailStatus = () => {
    const gmail = getGmailApiConfig();
    const smtp = getSmtpConfig();
    const order = resolveProviderOrder();
    const active = order.filter((p) => (p === "gmail_api" ? gmail.configured : smtp.configured));
    return {
        mode: (readEnv("EMAIL_PROVIDER") || "auto").toLowerCase(),
        from: getFromAddress(),
        gmail_api: { configured: gmail.configured, missing: gmail.missing },
        smtp: { configured: smtp.configured, missing: smtp.configured ? [] : smtp.missing },
        active
    };
};

// -----------------------------------------------------------------------------
// Error classification
// -----------------------------------------------------------------------------

const TRANSIENT_NET_CODES = new Set(["ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "EPIPE", "ESOCKET", "ECONNECTION", "ETIMEOUT", "TimeoutError", "ABORT_ERR"]);

const classifyGoogleError = (err) => {
    const data = err?.response?.data;
    const oauthError = typeof data?.error === "string" ? data.error : "";
    const apiMessage = data?.error?.message || data?.error_description || err?.message || "";
    const status = Number(err?.status || err?.response?.status || (typeof err?.code === "number" ? err.code : 0));
    const reasons = JSON.stringify(data?.error?.errors || data?.error?.details || "");
    const haystack = `${oauthError} ${apiMessage} ${reasons}`.toLowerCase();

    if (oauthError === "invalid_grant" || haystack.includes("invalid_grant")) {
        return new MailError("Gmail refresh token is expired or revoked", {
            code: ERROR_CODES.AUTH_EXPIRED,
            provider: "gmail_api",
            hint:
                "The GOOGLE_REFRESH_TOKEN is no longer valid. This happens every 7 days while the Google OAuth consent screen is in 'Testing' mode, " +
                "or after the token is revoked / the Google password is changed. Publish the consent screen ('In production') and generate a new token with: npm run email:token",
            cause: err
        });
    }
    if (oauthError === "invalid_client" || oauthError === "unauthorized_client" || haystack.includes("invalid_client") || haystack.includes("unauthorized_client")) {
        return new MailError("Google OAuth client credentials are invalid", {
            code: ERROR_CODES.AUTH_INVALID_CLIENT,
            provider: "gmail_api",
            hint: "Check GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET - they must belong to the same OAuth client that issued GOOGLE_REFRESH_TOKEN.",
            cause: err
        });
    }
    if (haystack.includes("insufficient") && (haystack.includes("scope") || haystack.includes("permission"))) {
        return new MailError("Gmail token is missing the gmail.send permission", {
            code: ERROR_CODES.AUTH_SCOPE,
            provider: "gmail_api",
            hint: "Generate a new refresh token with the https://www.googleapis.com/auth/gmail.send scope: npm run email:token",
            cause: err
        });
    }
    if (haystack.includes("has not been used") || haystack.includes("accessnotconfigured") || haystack.includes("service_disabled") || haystack.includes("is disabled")) {
        return new MailError("Gmail API is not enabled for this Google Cloud project", {
            code: ERROR_CODES.API_DISABLED,
            provider: "gmail_api",
            hint: "Enable 'Gmail API' in Google Cloud Console > APIs & Services > Library for the project that owns GOOGLE_CLIENT_ID.",
            cause: err
        });
    }
    if (status === 429 || haystack.includes("ratelimit") || haystack.includes("quota")) {
        return new MailError("Gmail sending limit reached", {
            code: ERROR_CODES.RATE_LIMITED,
            provider: "gmail_api",
            hint: "Gmail limits how many emails an account may send per day. Wait, or configure an SMTP fallback / another sender.",
            cause: err
        });
    }
    if (status === 400 && (haystack.includes("recipient") || haystack.includes("invalid to header") || haystack.includes("invalid address"))) {
        return new MailError("Recipient address was rejected", { code: ERROR_CODES.INVALID_RECIPIENT, provider: "gmail_api", cause: err });
    }
    if (status >= 500 || TRANSIENT_NET_CODES.has(String(err?.code)) || TRANSIENT_NET_CODES.has(String(err?.name))) {
        return new MailError("Temporary problem reaching Gmail", {
            code: ERROR_CODES.TRANSIENT,
            provider: "gmail_api",
            retryable: true,
            hint: "Network or Google outage; the request will be retried.",
            cause: err
        });
    }
    return new MailError(apiMessage || "Gmail API request failed", { code: ERROR_CODES.FAILED, provider: "gmail_api", cause: err });
};

const classifySmtpError = (err) => {
    const code = String(err?.code || "");
    if (code === "EAUTH" || err?.responseCode === 535) {
        return new MailError("SMTP authentication failed", {
            code: ERROR_CODES.SMTP_AUTH,
            provider: "smtp",
            hint: "Check SMTP_USER / SMTP_PASS. For Gmail use a 16-character App Password (GMAIL_APP_PASSWORD), not the normal account password.",
            cause: err
        });
    }
    if (err?.responseCode >= 500 && err?.responseCode < 600 && /recipient|mailbox|user unknown/i.test(err?.response || err?.message || "")) {
        return new MailError("Recipient address was rejected", { code: ERROR_CODES.INVALID_RECIPIENT, provider: "smtp", cause: err });
    }
    if (TRANSIENT_NET_CODES.has(code) || (err?.responseCode >= 400 && err?.responseCode < 500)) {
        return new MailError("Temporary problem reaching the SMTP server", {
            code: ERROR_CODES.TRANSIENT,
            provider: "smtp",
            retryable: true,
            hint: "Many cloud hosts block outbound SMTP ports (25/465/587). Prefer the Gmail API provider there.",
            cause: err
        });
    }
    return new MailError(err?.message || "SMTP delivery failed", { code: ERROR_CODES.FAILED, provider: "smtp", cause: err });
};

// -----------------------------------------------------------------------------
// MIME builder (RFC 5322 compliant, handles UTF-8 / emoji / long lines)
// -----------------------------------------------------------------------------

const buildRawMessage = async ({ from, to, subject, text, html }) => {
    const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
    const info = await builder.sendMail({
        from,
        to,
        subject,
        text: text || undefined,
        html: html || undefined
    });
    return info.message; // Buffer
};

// -----------------------------------------------------------------------------
// Providers
// -----------------------------------------------------------------------------

const REQUEST_TIMEOUT_MS = 20000;

let gmailClientCache = { key: "", gmail: null, auth: null };

const getGmailClient = (cfg) => {
    const key = `${cfg.clientId}|${cfg.clientSecret}|${cfg.refreshToken}`;
    if (gmailClientCache.key !== key) {
        const auth = new google.auth.OAuth2({
            clientId: cfg.clientId,
            clientSecret: cfg.clientSecret,
            transporterOptions: { timeout: REQUEST_TIMEOUT_MS }
        });
        auth.setCredentials({ refresh_token: cfg.refreshToken });
        gmailClientCache = { key, auth, gmail: google.gmail({ version: "v1", auth }) };
    }
    return gmailClientCache;
};

const sendViaGmailApi = async (message) => {
    const cfg = getGmailApiConfig();
    if (!cfg.configured) {
        throw new MailError(`Gmail API is not configured (missing: ${cfg.missing.join(", ")})`, {
            code: ERROR_CODES.NOT_CONFIGURED,
            provider: "gmail_api"
        });
    }

    try {
        const raw = (await buildRawMessage(message)).toString("base64url");
        const { gmail } = getGmailClient(cfg);
        const res = await gmail.users.messages.send(
            { userId: "me", requestBody: { raw } },
            { timeout: REQUEST_TIMEOUT_MS }
        );
        return { provider: "gmail_api", messageId: res.data?.id || null };
    } catch (err) {
        if (err instanceof MailError) throw err;
        throw classifyGoogleError(err);
    }
};

const sendViaSmtp = async (message) => {
    const cfg = getSmtpConfig();
    if (!cfg.configured) {
        throw new MailError(`SMTP is not configured (missing: ${cfg.missing.join(", ")})`, {
            code: ERROR_CODES.NOT_CONFIGURED,
            provider: "smtp"
        });
    }

    const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: { user: cfg.user, pass: cfg.pass },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: REQUEST_TIMEOUT_MS
    });

    try {
        const info = await transporter.sendMail(message);
        return { provider: "smtp", messageId: info.messageId || null };
    } catch (err) {
        throw classifySmtpError(err);
    } finally {
        transporter.close();
    }
};

const PROVIDERS = { gmail_api: sendViaGmailApi, smtp: sendViaSmtp };

// -----------------------------------------------------------------------------
// Public API
// -----------------------------------------------------------------------------

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const EMAIL_RE = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;

const withRetry = async (fn, attempts = 3) => {
    const baseDelay = Number(process.env.EMAIL_RETRY_DELAY_MS ?? 600);
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await fn();
        } catch (err) {
            lastError = err;
            if (!(err instanceof MailError) || !err.retryable || attempt === attempts) throw err;
            await sleep(baseDelay * attempt);
        }
    }
    throw lastError;
};

const logFailure = (err) => {
    const parts = [`[Mail] ${err.code || "ERROR"}${err.provider ? ` via ${err.provider}` : ""}: ${err.message}`];
    if (err.hint) parts.push(`  -> ${err.hint}`);
    console.error(parts.join("\n"));
};

/**
 * Send an email.
 *
 * @param {string} to
 * @param {string} subject
 * @param {string} [text]
 * @param {string} [html]
 * @returns {Promise<{provider: string, messageId: string|null}>}
 * @throws {MailError}
 */
const sendEmail = async (to, subject, text, html) => {
    const recipient = typeof to === "string" ? to.trim() : "";
    if (!recipient) {
        throw new MailError("Recipient email is missing", { code: ERROR_CODES.INVALID_RECIPIENT });
    }
    if (!EMAIL_RE.test(recipient)) {
        throw new MailError("Recipient email is invalid", { code: ERROR_CODES.INVALID_RECIPIENT });
    }
    if (!text && !html) {
        throw new MailError("Email has no content", { code: ERROR_CODES.FAILED });
    }

    const message = { from: getFromAddress(), to: recipient, subject, text, html };

    const order = resolveProviderOrder();
    const configured = order.filter((name) => (name === "gmail_api" ? getGmailApiConfig().configured : getSmtpConfig().configured));

    if (configured.length === 0) {
        const status = getMailStatus();
        const err = new MailError("No email provider is configured", {
            code: ERROR_CODES.NOT_CONFIGURED,
            hint:
                `Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN and GMAIL_USER (missing: ${status.gmail_api.missing.join(", ") || "none"}), ` +
                "or configure SMTP_HOST / SMTP_USER / SMTP_PASS."
        });
        logFailure(err);
        throw err;
    }

    let lastError;
    for (const name of configured) {
        try {
            return await withRetry(() => PROVIDERS[name](message));
        } catch (err) {
            lastError = err;
            logFailure(err);
            if (err.code === ERROR_CODES.INVALID_RECIPIENT) break; // another provider will not help
        }
    }
    throw lastError;
};

/**
 * Check every configured provider without sending an email.
 * Used at server start-up and by `npm run email:test`.
 */
const verifyMailTransport = async () => {
    const status = getMailStatus();
    const results = [];

    for (const name of status.active) {
        if (name === "gmail_api") {
            try {
                const cfg = getGmailApiConfig();
                const { auth } = getGmailClient(cfg);
                const { token } = await auth.getAccessToken();
                if (!token) throw new Error("No access token returned");

                let scopeOk = true;
                let scopes = [];
                try {
                    const info = await auth.getTokenInfo(token);
                    scopes = info.scopes || [];
                    scopeOk = scopes.some((s) => /gmail\.(send|compose|modify)$|mail\.google\.com\/?$/.test(s));
                } catch (_) {
                    /* tokeninfo is best-effort */
                }
                if (!scopeOk) {
                    results.push({
                        provider: "gmail_api",
                        ok: false,
                        code: ERROR_CODES.AUTH_SCOPE,
                        error: "Token works but lacks the gmail.send scope",
                        hint: "Generate a new refresh token: npm run email:token"
                    });
                } else {
                    results.push({ provider: "gmail_api", ok: true, scopes });
                }
            } catch (err) {
                const e = err instanceof MailError ? err : classifyGoogleError(err);
                results.push({ provider: "gmail_api", ok: false, code: e.code, error: e.message, hint: e.hint });
            }
        } else if (name === "smtp") {
            const cfg = getSmtpConfig();
            const transporter = nodemailer.createTransport({
                host: cfg.host,
                port: cfg.port,
                secure: cfg.secure,
                auth: { user: cfg.user, pass: cfg.pass },
                connectionTimeout: 10000,
                greetingTimeout: 10000
            });
            try {
                await transporter.verify();
                results.push({ provider: "smtp", ok: true });
            } catch (err) {
                const e = classifySmtpError(err);
                results.push({ provider: "smtp", ok: false, code: e.code, error: e.message, hint: e.hint });
            } finally {
                transporter.close();
            }
        }
    }

    return { ok: results.some((r) => r.ok), configured: status.active.length > 0, status, results };
};

module.exports = {
    sendEmail,
    verifyMailTransport,
    getMailStatus,
    buildRawMessage,
    MailError,
    ERROR_CODES
};
