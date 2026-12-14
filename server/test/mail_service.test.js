// NOTE: intentionally does NOT load the real .env - this suite must never send real email.
const assert = require("assert");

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

const MAIL_ENV_KEYS = ["BREVO_API_KEY", "EMAIL_FROM", "EMAIL_FROM_NAME"];
const originalEnv = {};
MAIL_ENV_KEYS.forEach((k) => { originalEnv[k] = process.env[k]; });

const resetEnv = () => {
    MAIL_ENV_KEYS.forEach((k) => delete process.env[k]);
    process.env.EMAIL_RETRY_DELAY_MS = "1";
};

const configureBrevo = () => {
    process.env.BREVO_API_KEY = "xkeysib-test";
    process.env.EMAIL_FROM = "sender@example.com";
};

// Stub fetch so no network call is ever made.
const brevoCalls = [];
const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
let brevoBehavior = async () => reply(201, { messageId: "brevo-msg-1" });
global.fetch = async (url, options) => {
    brevoCalls.push({ url, options });
    return brevoBehavior();
};
const sentBody = (call) => JSON.parse(call.options.body);
const decodeSent = (call) => `${sentBody(call).textContent}\n${sentBody(call).htmlContent}`;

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
        brevoCalls.length = 0;
        await assert.rejects(
            () => mail.sendEmail("user@example.com", "Hi", "text"),
            (err) => err instanceof mail.MailError && err.code === mail.ERROR_CODES.NOT_CONFIGURED
        );
        assert.strictEqual(brevoCalls.length, 0);
    });

    await runTest("Placeholder values count as not configured", () => {
        resetEnv();
        process.env.BREVO_API_KEY = "your_brevo_api_key";
        process.env.EMAIL_FROM = "your_verified_sender_email";
        assert.deepStrictEqual(mail.getMailStatus().active, []);
    });

    await runTest("Invalid / empty recipient is rejected before Brevo is called", async () => {
        resetEnv();
        configureBrevo();
        brevoCalls.length = 0;
        for (const bad of ["", null, undefined, "not-an-email", "a b@c.com"]) {
            await assert.rejects(() => mail.sendEmail(bad, "Hi", "t"), (err) => err.code === mail.ERROR_CODES.INVALID_RECIPIENT);
        }
        assert.strictEqual(brevoCalls.length, 0);
    });

    // -----------------------------------------------------------------------
    // 3. Brevo delivery
    // -----------------------------------------------------------------------
    await runTest("Sends the expected Brevo request", async () => {
        resetEnv();
        configureBrevo();
        brevoCalls.length = 0;
        const result = await mail.sendEmail("patient@example.com", "Verify", "code 123456", "<p>123456</p>");
        assert.deepStrictEqual(result, { provider: "brevo", messageId: "brevo-msg-1" });
        assert.strictEqual(brevoCalls[0].url, "https://api.brevo.com/v3/smtp/email");
        assert.strictEqual(brevoCalls[0].options.method, "POST");
        assert.strictEqual(brevoCalls[0].options.headers["api-key"], "xkeysib-test");
        assert.deepStrictEqual(sentBody(brevoCalls[0]), {
            sender: { name: "MEDCARE AI", email: "sender@example.com" },
            to: [{ email: "patient@example.com" }],
            subject: "Verify",
            htmlContent: "<p>123456</p>",
            textContent: "code 123456"
        });
    });

    // -----------------------------------------------------------------------
    // 4. Failure classification & retry
    // -----------------------------------------------------------------------
    for (const [label, status, data, code, attempts] of [
        ["bad API key", 401, { code: "unauthorized", message: "Key not found" }, "AUTH_INVALID", 1],
        ["blocked IP", 401, { code: "unauthorized", message: "We have detected you are using an unrecognised IP address" }, "IP_BLOCKED", 1],
        ["no credits", 402, { code: "not_enough_credits", message: "Not enough credits" }, "QUOTA_EXCEEDED", 1],
        ["bad sender", 400, { code: "invalid_parameter", message: "sender is not valid" }, "SENDER_REJECTED", 1],
        ["server error", 503, {}, "TRANSIENT", 3],
    ]) {
        await runTest(`Brevo ${label} -> ${code}`, async () => {
            resetEnv();
            configureBrevo();
            brevoCalls.length = 0;
            brevoBehavior = async () => reply(status, data);
            await assert.rejects(() => mail.sendEmail("a@b.com", "s", "t"), (err) => err.code === mail.ERROR_CODES[code]);
            assert.strictEqual(brevoCalls.length, attempts);
        });
    }

    await runTest("Network errors are retried and then succeed", async () => {
        resetEnv();
        configureBrevo();
        brevoCalls.length = 0;
        brevoBehavior = async () => {
            if (brevoCalls.length < 3) throw new TypeError("fetch failed");
            return reply(201, { messageId: "after-retry" });
        };
        assert.strictEqual((await mail.sendEmail("a@b.com", "s", "t")).messageId, "after-retry");
    });

    await runTest("verifyMailTransport checks the key without sending", async () => {
        resetEnv();
        configureBrevo();
        brevoCalls.length = 0;
        brevoBehavior = async () => reply(200, {});
        assert.strictEqual((await mail.verifyMailTransport()).ok, true);
        assert.strictEqual(brevoCalls.length, 0);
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
        configureBrevo();
        brevoCalls.length = 0;
        brevoBehavior = async () => reply(201, { messageId: "otp-1" });

        await otpUtil.sendAccountVerificationMail("482913", "org@hospital.org", { expiresInMinutes: 5 });
        const raw = decodeSent(brevoCalls[0]);
        assert(raw.includes("482913"));
        assert(raw.includes("expires in 5 minutes"));
    });

    await runTest("sendResetPassMail defaults to a 10 minute expiry", async () => {
        resetEnv();
        configureBrevo();
        brevoCalls.length = 0;
        brevoBehavior = async () => reply(201, { messageId: "otp-2" });
        await otpUtil.sendResetPassMail("100200", "user@example.com");
        assert(decodeSent(brevoCalls[0]).includes("valid for 10 minutes"));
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
        configureBrevo();
        brevoCalls.length = 0;
        brevoBehavior = async () => reply(201, { messageId: "outbox-1" });

        const result = await outboxService.dispatchNotification({
            recipientEmail: "admin@hospital.org",
            type: "ORGANIZATION_APPROVED",
            payload: { organizationName: "Metro General Hospital" }
        });
        assert.strictEqual(result.provider, "brevo");
        assert.strictEqual(brevoCalls.length, 1);
        assert(decodeSent(brevoCalls[0]).includes("Metro General Hospital"));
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
            otpUtil.sendAccountVerificationMail = async () => { throw new mail.MailError("boom", { code: mail.ERROR_CODES.AUTH_INVALID }); };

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
            otpUtil.sendAccountVerificationMail = async (otp, email, opts) => { received = { otp, email, opts }; return { provider: "brevo" }; };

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
            otpUtil.sendAccountVerificationMail = async () => { throw new mail.MailError("Brevo API key is invalid", { code: mail.ERROR_CODES.AUTH_INVALID }); };

            const out = makeRes();
            await organizationController.resendVerificationOtp({ body: { email: "apex@hospital.org" } }, out.res);
            assert.strictEqual(out.status, 503);
            assert.strictEqual(out.json.status, "failed");
            assert.strictEqual(out.json.emailSent, false);
            assert.strictEqual(out.json.msg, otpUtil.EMAIL_DELIVERY_FAILED_MSG);
            assert(saved, "new OTP is still stored so a later retry works");
            assert(!/api key/i.test(JSON.stringify(out.json)), "internal error text must not leak");
        });
    });

    await runTest("Resend OTP: success returns 200 with emailSent=true", async () => {
        await withOrgMocks(async () => {
            Organization.findOne = async () => ({ email: "apex@hospital.org", isEmailVerified: false, save: async () => {} });
            otpUtil.sendAccountVerificationMail = async () => ({ provider: "brevo" });

            const out = makeRes();
            await organizationController.resendVerificationOtp({ body: { email: "apex@hospital.org" } }, out.res);
            assert.strictEqual(out.status, 200);
            assert.strictEqual(out.json.emailSent, true);
        });
    });

    // -----------------------------------------------------------------------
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
