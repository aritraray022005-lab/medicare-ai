// NOTE: intentionally does NOT load the real .env - this suite must never send real email.
const assert = require("assert");
const net = require("net");
const { google } = require("googleapis");

console.log("=== Running Mail Service & OTP Email Tests ===");

let passed = 0;
let total = 0;

async function runTest(name, fn) {
    total++;
    try {
        await fn();
        console.log(`  [PASS] ${name}`);
        passed++;
    } catch (err) {
        console.error(`  [FAIL] ${name}:`, err.message);
    }
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const MAIL_ENV_KEYS = [
    "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN", "GMAIL_USER", "GMAIL_APP_PASSWORD",
    "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS",
    "EMAIL_PROVIDER", "EMAIL_FROM", "EMAIL_FROM_NAME"
];
const originalEnv = {};
MAIL_ENV_KEYS.forEach((k) => { originalEnv[k] = process.env[k]; });

const resetEnv = () => {
    MAIL_ENV_KEYS.forEach((k) => delete process.env[k]);
    process.env.EMAIL_RETRY_DELAY_MS = "1";
};

const configureGmail = () => {
    process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "client-secret";
    process.env.GOOGLE_REFRESH_TOKEN = "1//refresh-token";
    process.env.GMAIL_USER = "sender@example.com";
};

// Stub the Gmail REST client so no network call is ever made.
const gmailCalls = [];
let gmailBehavior = async () => ({ data: { id: "gmail-msg-1" } });
google.gmail = () => ({
    users: {
        messages: {
            send: async (params, options) => {
                gmailCalls.push({ params, options });
                return gmailBehavior(params);
            }
        }
    }
});

const googleError = ({ status, error, description, code }) => {
    const e = new Error(error || description || "Google API error");
    e.status = status;
    e.code = code ?? status;
    e.response = { status, data: error ? { error, error_description: description } : { error: { message: description } } };
    return e;
};

const decodeRaw = (call) => Buffer.from(call.params.requestBody.raw, "base64url").toString("utf8");

// Minimal in-process SMTP server that records delivered messages.
const startFakeSmtp = () =>
    new Promise((resolve) => {
        const received = [];
        const server = net.createServer((socket) => {
            let inData = false;
            let body = "";
            let pending = "";
            socket.write("220 fake ESMTP ready\r\n");
            socket.on("data", (chunk) => {
                pending += chunk.toString("utf8");
                let idx;
                while ((idx = pending.indexOf("\r\n")) !== -1) {
                    const line = pending.slice(0, idx);
                    pending = pending.slice(idx + 2);
                    if (inData) {
                        if (line === ".") {
                            inData = false;
                            received.push(body);
                            body = "";
                            socket.write("250 OK queued\r\n");
                        } else {
                            body += (line.startsWith("..") ? line.slice(1) : line) + "\r\n";
                        }
                        continue;
                    }
                    const cmd = line.toUpperCase();
                    if (cmd.startsWith("EHLO")) socket.write("250-fake\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
                    else if (cmd.startsWith("AUTH")) socket.write("235 2.7.0 Authentication successful\r\n");
                    else if (cmd === "DATA") { inData = true; socket.write("354 go ahead\r\n"); }
                    else if (cmd === "QUIT") { socket.write("221 bye\r\n"); socket.end(); }
                    else socket.write("250 OK\r\n");
                }
            });
            socket.on("error", () => {});
        });
        server.listen(0, "127.0.0.1", () => resolve({ server, received, port: server.address().port }));
    });

(async () => {
    const mail = require("../src/services/mail.service");
    const otpUtil = require("../src/util/otp.util");
    const outboxService = require("../src/services/outbox.service");

    // -----------------------------------------------------------------------
    // 1. Regression: the exact bug that broke outbox emails
    // -----------------------------------------------------------------------
    await runTest("otp.util exports sendEmail (outbox dispatch depended on it)", () => {
        assert.strictEqual(typeof otpUtil.sendEmail, "function");
        assert.strictEqual(typeof otpUtil.sendAccountVerificationMail, "function");
        assert.strictEqual(typeof otpUtil.sendResetPassMail, "function");
    });

    await runTest("generateOTP always returns a 6 digit numeric string", () => {
        for (let i = 0; i < 500; i++) {
            const otp = otpUtil.generateOTP();
            assert(/^\d{6}$/.test(otp), `bad OTP: ${otp}`);
        }
    });

    // -----------------------------------------------------------------------
    // 2. Configuration handling
    // -----------------------------------------------------------------------
    await runTest("Missing configuration fails loudly with EMAIL_NOT_CONFIGURED", async () => {
        resetEnv();
        gmailCalls.length = 0;
        await assert.rejects(
            () => mail.sendEmail("user@example.com", "Hi", "text", "<p>html</p>"),
            (err) => err instanceof mail.MailError && err.code === mail.ERROR_CODES.NOT_CONFIGURED
        );
        assert.strictEqual(gmailCalls.length, 0);
    });

    await runTest("Placeholder values from .env.example count as not configured", async () => {
        resetEnv();
        process.env.GOOGLE_CLIENT_ID = "your_google_client_id";
        process.env.GOOGLE_CLIENT_SECRET = "your_google_client_secret";
        process.env.GOOGLE_REFRESH_TOKEN = "your_google_refresh_token";
        process.env.GMAIL_USER = "your_gmail_address";
        const status = mail.getMailStatus();
        assert.strictEqual(status.gmail_api.configured, false);
        assert.deepStrictEqual(status.active, []);
    });

    await runTest("Quoted env values are unwrapped", () => {
        resetEnv();
        configureGmail();
        process.env.GOOGLE_REFRESH_TOKEN = '"1//quoted-token"  ';
        assert.strictEqual(mail.getMailStatus().gmail_api.configured, true);
    });

    // -----------------------------------------------------------------------
    // 3. Gmail API delivery
    // -----------------------------------------------------------------------
    await runTest("Invalid / empty recipient is rejected before any provider is called", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        for (const bad of ["", null, undefined, "not-an-email", "a b@c.com"]) {
            await assert.rejects(
                () => mail.sendEmail(bad, "Hi", "t", "<p>h</p>"),
                (err) => err.code === mail.ERROR_CODES.INVALID_RECIPIENT
            );
        }
        assert.strictEqual(gmailCalls.length, 0);
    });

    await runTest("Gmail API send builds a valid MIME message (utf-8 subject, text + html parts)", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        gmailBehavior = async () => ({ data: { id: "abc123" } });

        const result = await mail.sendEmail("patient@example.com", "🔒 Verify Your Account", "code 123456", "<p>code <b>123456</b> – café</p>");
        assert.deepStrictEqual(result, { provider: "gmail_api", messageId: "abc123" });
        assert.strictEqual(gmailCalls.length, 1);
        assert.strictEqual(gmailCalls[0].params.userId, "me");

        const raw = decodeRaw(gmailCalls[0]);
        assert(/^From: MEDCARE AI <sender@example\.com>/m.test(raw), "From header");
        assert(/^To: patient@example\.com/m.test(raw), "To header");
        assert(/^Subject: =\?UTF-8\?[QB]\?/m.test(raw), "Subject must be RFC2047 encoded");
        assert(/^Date: /m.test(raw) && /^Message-ID: /m.test(raw), "Date and Message-ID present");
        assert(/Content-Type: multipart\/alternative/.test(raw));
        assert(/Content-Type: text\/plain/.test(raw) && /Content-Type: text\/html/.test(raw));
        assert(raw.includes("code 123456"));
        // every header line must be pure ASCII
        const headers = raw.split("\r\n\r\n")[0];
        assert(/^[\x00-\x7F]*$/.test(headers), "headers must be ASCII");
        // base64url alphabet only
        assert(/^[A-Za-z0-9_-]+$/.test(gmailCalls[0].params.requestBody.raw));
    });

    await runTest("EMAIL_FROM_NAME / EMAIL_FROM override the sender", async () => {
        resetEnv();
        configureGmail();
        process.env.EMAIL_FROM_NAME = "Medicare AI";
        process.env.EMAIL_FROM = "no-reply@example.com";
        gmailCalls.length = 0;
        gmailBehavior = async () => ({ data: { id: "x" } });
        await mail.sendEmail("a@b.com", "s", "t");
        assert(/^From: Medicare AI <no-reply@example\.com>/m.test(decodeRaw(gmailCalls[0])));
    });

    // -----------------------------------------------------------------------
    // 4. Failure classification & retry
    // -----------------------------------------------------------------------
    await runTest("Expired refresh token (invalid_grant) -> EMAIL_AUTH_EXPIRED with fix hint, no retry", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        gmailBehavior = async () => { throw googleError({ status: 400, error: "invalid_grant", description: "Token has been expired or revoked." }); };

        await assert.rejects(
            () => mail.sendEmail("a@b.com", "s", "t"),
            (err) =>
                err.code === mail.ERROR_CODES.AUTH_EXPIRED &&
                /npm run email:token/.test(err.hint) &&
                err.retryable === false
        );
        assert.strictEqual(gmailCalls.length, 1, "auth errors must not be retried");
    });

    await runTest("Gmail API disabled in Cloud project is detected", async () => {
        resetEnv();
        configureGmail();
        gmailBehavior = async () => { throw googleError({ status: 403, description: "Gmail API has not been used in project 123 before or it is disabled." }); };
        await assert.rejects(() => mail.sendEmail("a@b.com", "s", "t"), (err) => err.code === mail.ERROR_CODES.API_DISABLED);
    });

    await runTest("Insufficient scope is detected", async () => {
        resetEnv();
        configureGmail();
        gmailBehavior = async () => { throw googleError({ status: 403, description: "Request had insufficient authentication scopes." }); };
        await assert.rejects(() => mail.sendEmail("a@b.com", "s", "t"), (err) => err.code === mail.ERROR_CODES.AUTH_SCOPE);
    });

    await runTest("Transient network errors are retried and then succeed", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        let attempt = 0;
        gmailBehavior = async () => {
            attempt++;
            if (attempt < 3) { const e = new Error("socket hang up"); e.code = "ECONNRESET"; throw e; }
            return { data: { id: "after-retry" } };
        };
        const result = await mail.sendEmail("a@b.com", "s", "t");
        assert.strictEqual(result.messageId, "after-retry");
        assert.strictEqual(gmailCalls.length, 3);
    });

    await runTest("Persistent transient failure gives up after 3 attempts", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        gmailBehavior = async () => { const e = new Error("boom"); e.code = "ETIMEDOUT"; throw e; };
        await assert.rejects(() => mail.sendEmail("a@b.com", "s", "t"), (err) => err.code === mail.ERROR_CODES.TRANSIENT);
        assert.strictEqual(gmailCalls.length, 3);
    });

    // -----------------------------------------------------------------------
    // 5. SMTP provider + fallback (real SMTP conversation against a local fake server)
    // -----------------------------------------------------------------------
    const smtp = await startFakeSmtp();

    await runTest("SMTP provider delivers a message", async () => {
        resetEnv();
        process.env.SMTP_HOST = "127.0.0.1";
        process.env.SMTP_PORT = String(smtp.port);
        process.env.SMTP_SECURE = "false";
        process.env.SMTP_USER = "smtp-user@example.com";
        process.env.SMTP_PASS = "pw";
        smtp.received.length = 0;

        const result = await mail.sendEmail("dest@example.com", "SMTP subject", "smtp body 654321", "<p>smtp body 654321</p>");
        assert.strictEqual(result.provider, "smtp");
        assert.strictEqual(smtp.received.length, 1);
        assert(smtp.received[0].includes("654321"));
        assert(/^To: dest@example\.com/m.test(smtp.received[0]));
    });

    await runTest("Falls back to SMTP automatically when the Gmail token is expired", async () => {
        resetEnv();
        configureGmail();
        process.env.SMTP_HOST = "127.0.0.1";
        process.env.SMTP_PORT = String(smtp.port);
        process.env.SMTP_SECURE = "false";
        process.env.SMTP_USER = "smtp-user@example.com";
        process.env.SMTP_PASS = "pw";
        smtp.received.length = 0;
        gmailCalls.length = 0;
        gmailBehavior = async () => { throw googleError({ status: 400, error: "invalid_grant" }); };

        const result = await mail.sendEmail("dest@example.com", "Fallback", "fallback body 111222");
        assert.strictEqual(result.provider, "smtp");
        assert.strictEqual(gmailCalls.length, 1);
        assert.strictEqual(smtp.received.length, 1);
        assert(smtp.received[0].includes("111222"));
    });

    await runTest("EMAIL_PROVIDER=smtp never touches the Gmail API", async () => {
        resetEnv();
        configureGmail();
        process.env.EMAIL_PROVIDER = "smtp";
        process.env.SMTP_HOST = "127.0.0.1";
        process.env.SMTP_PORT = String(smtp.port);
        process.env.SMTP_SECURE = "false";
        process.env.SMTP_USER = "u";
        process.env.SMTP_PASS = "p";
        gmailCalls.length = 0;
        gmailBehavior = async () => ({ data: { id: "should-not-be-used" } });
        const result = await mail.sendEmail("dest@example.com", "S", "T");
        assert.strictEqual(result.provider, "smtp");
        assert.strictEqual(gmailCalls.length, 0);
    });

    await runTest("SMTP_PASS / GMAIL_APP_PASSWORD shortcut resolves to smtp.gmail.com:465", () => {
        resetEnv();
        process.env.GMAIL_USER = "me@gmail.com";
        process.env.GMAIL_APP_PASSWORD = "abcd efgh ijkl mnop";
        const status = mail.getMailStatus();
        assert.deepStrictEqual(status.active, ["smtp"]);
    });

    await runTest("verifyMailTransport reports SMTP health without sending", async () => {
        resetEnv();
        process.env.SMTP_HOST = "127.0.0.1";
        process.env.SMTP_PORT = String(smtp.port);
        process.env.SMTP_SECURE = "false";
        process.env.SMTP_USER = "u";
        process.env.SMTP_PASS = "p";
        smtp.received.length = 0;
        const report = await mail.verifyMailTransport();
        assert.strictEqual(report.ok, true);
        assert.strictEqual(report.results[0].provider, "smtp");
        assert.strictEqual(smtp.received.length, 0);
    });

    await runTest("verifyMailTransport explains an expired Gmail refresh token", async () => {
        resetEnv();
        configureGmail();
        const proto = google.auth.OAuth2.prototype;
        const original = proto.getAccessToken;
        proto.getAccessToken = async () => { throw googleError({ status: 400, error: "invalid_grant", description: "Token has been expired or revoked." }); };
        try {
            const report = await mail.verifyMailTransport();
            assert.strictEqual(report.ok, false);
            assert.strictEqual(report.results[0].code, mail.ERROR_CODES.AUTH_EXPIRED);
            assert(/email:token/.test(report.results[0].hint));
        } finally {
            proto.getAccessToken = original;
        }
    });

    await runTest("verifyMailTransport on an unconfigured server reports configured=false", async () => {
        resetEnv();
        const report = await mail.verifyMailTransport();
        assert.strictEqual(report.configured, false);
        assert.strictEqual(report.ok, false);
    });

    // -----------------------------------------------------------------------
    // 6. OTP emails end-to-end (through the same functions controllers call)
    // -----------------------------------------------------------------------
    await runTest("sendAccountVerificationMail sends OTP and states the real expiry", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        gmailBehavior = async () => ({ data: { id: "otp-1" } });

        await otpUtil.sendAccountVerificationMail("482913", "org@hospital.org", { expiresInMinutes: 5 });
        const raw = decodeRaw(gmailCalls[0]);
        assert(raw.includes("482913"));
        assert(raw.includes("expires in 5 minutes"));
    });

    await runTest("sendResetPassMail defaults to a 10 minute expiry", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        gmailBehavior = async () => ({ data: { id: "otp-2" } });
        await otpUtil.sendResetPassMail("100200", "user@example.com");
        assert(decodeRaw(gmailCalls[0]).includes("valid for 10 minutes"));
    });

    await runTest("OTP email HTML escapes its inputs", () => {
        const html = otpUtil.renderOtpEmail({
            title: "t",
            heading: "<script>x</script>",
            intro: "i",
            otpCode: "<b>1</b>",
            expiresInMinutes: 10,
            ignoreNote: "n"
        });
        assert(!html.includes("<script>x</script>"));
        assert(!html.includes("<b>1</b>"));
    });

    // -----------------------------------------------------------------------
    // 7. Outbox notifications use the real sender by default (was crashing)
    // -----------------------------------------------------------------------
    await runTest("Outbox dispatchNotification delivers through the default sender", async () => {
        resetEnv();
        configureGmail();
        gmailCalls.length = 0;
        gmailBehavior = async () => ({ data: { id: "outbox-1" } });

        const result = await outboxService.dispatchNotification({
            recipientEmail: "admin@hospital.org",
            type: "ORGANIZATION_APPROVED",
            payload: { organizationName: "Metro General Hospital" }
        });
        assert.strictEqual(result.provider, "gmail_api");
        assert.strictEqual(gmailCalls.length, 1);
        assert(decodeRaw(gmailCalls[0]).includes("Metro General Hospital"));
    });

    // -----------------------------------------------------------------------
    // 8. Organization controller reports delivery problems instead of hiding them
    // -----------------------------------------------------------------------
    process.env.MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/test";
    process.env.PORT = process.env.PORT || "5000";
    process.env.JWT_TOKEN_SECRET = process.env.JWT_TOKEN_SECRET || "test-secret";

    const Organization = require("../src/models/organization.model");
    const organizationController = require("../src/controller/organization.controller");

    const makeRes = () => {
        const out = { status: null, json: null };
        out.res = { status: (code) => { out.status = code; return { json: (data) => { out.json = data; } }; } };
        return out;
    };

    const registerBody = () => ({
        name: "Apex Clinic",
        email: "Apex@Hospital.org",
        phone: "+91-9876543210",
        password: "SecurePassword123!",
        type: "Clinic",
        registrationNumber: "REG-1",
        address: { city: "Kolkata", state: "West Bengal" }
    });

    const withOrgMocks = async (fn) => {
        const origFindOne = Organization.findOne;
        const origCreate = Organization.create;
        const origSend = otpUtil.sendAccountVerificationMail;
        try {
            await fn();
        } finally {
            Organization.findOne = origFindOne;
            Organization.create = origCreate;
            otpUtil.sendAccountVerificationMail = origSend;
        }
    };

    await runTest("Register: email failure is reported (emailSent=false) but the account is still created", async () => {
        await withOrgMocks(async () => {
            Organization.findOne = async () => null;
            Organization.create = async (doc) => ({ _id: "org1", ...doc });
            otpUtil.sendAccountVerificationMail = async () => { throw new mail.MailError("boom", { code: mail.ERROR_CODES.AUTH_EXPIRED }); };

            const out = makeRes();
            await organizationController.register({ body: registerBody() }, out.res);
            assert.strictEqual(out.status, 201);
            assert.strictEqual(out.json.emailSent, false);
            assert(/couldn.t send/i.test(out.json.msg), out.json.msg);
            assert(!/boom/.test(JSON.stringify(out.json)), "internal error text must not leak to the client");
        });
    });

    await runTest("Register: successful delivery returns emailSent=true and passes the 10 minute expiry", async () => {
        await withOrgMocks(async () => {
            Organization.findOne = async () => null;
            Organization.create = async (doc) => ({ _id: "org1", ...doc });
            let received;
            otpUtil.sendAccountVerificationMail = async (otp, email, opts) => { received = { otp, email, opts }; return { provider: "gmail_api" }; };

            const out = makeRes();
            await organizationController.register({ body: registerBody() }, out.res);
            assert.strictEqual(out.status, 201);
            assert.strictEqual(out.json.emailSent, true);
            assert(/^\d{6}$/.test(received.otp));
            assert.strictEqual(received.email, "apex@hospital.org");
            assert.deepStrictEqual(received.opts, { expiresInMinutes: 10 });
        });
    });

    await runTest("Resend OTP: delivery failure returns 503 with a safe message (was silently 200)", async () => {
        await withOrgMocks(async () => {
            let saved = false;
            Organization.findOne = async () => ({ email: "apex@hospital.org", isEmailVerified: false, save: async () => { saved = true; } });
            otpUtil.sendAccountVerificationMail = async () => { throw new mail.MailError("Gmail refresh token is expired", { code: mail.ERROR_CODES.AUTH_EXPIRED }); };

            const out = makeRes();
            await organizationController.resendVerificationOtp({ body: { email: "apex@hospital.org" } }, out.res);
            assert.strictEqual(out.status, 503);
            assert.strictEqual(out.json.status, "failed");
            assert.strictEqual(out.json.emailSent, false);
            assert.strictEqual(out.json.msg, otpUtil.EMAIL_DELIVERY_FAILED_MSG);
            assert(saved, "new OTP is still stored so a later retry works");
            assert(!/refresh token/i.test(JSON.stringify(out.json)), "internal error text must not leak");
        });
    });

    await runTest("Resend OTP: success returns 200 with emailSent=true", async () => {
        await withOrgMocks(async () => {
            Organization.findOne = async () => ({ email: "apex@hospital.org", isEmailVerified: false, save: async () => {} });
            otpUtil.sendAccountVerificationMail = async () => ({ provider: "gmail_api" });

            const out = makeRes();
            await organizationController.resendVerificationOtp({ body: { email: "apex@hospital.org" } }, out.res);
            assert.strictEqual(out.status, 200);
            assert.strictEqual(out.json.emailSent, true);
        });
    });

    // -----------------------------------------------------------------------
    smtp.server.close();
    MAIL_ENV_KEYS.forEach((k) => {
        if (originalEnv[k] === undefined) delete process.env[k];
        else process.env[k] = originalEnv[k];
    });

    console.log(`\nMail Service Test Results: ${passed}/${total} passed.\n`);
    process.exit(passed === total ? 0 : 1);
})().catch((err) => {
    console.error("Test suite runtime error:", err);
    process.exit(1);
});
