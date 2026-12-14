/**
 * Email diagnostics.
 *
 *   npm run email:test                    -> show configuration + verify credentials (sends nothing)
 *   npm run email:test -- you@example.com -> additionally send a real verification email
 *
 * Exit code is 0 only when the transport works (and the test email, if requested, was sent).
 */
require("dotenv").config();

const { getMailStatus, verifyMailTransport } = require("../services/mail.service");
const { sendAccountVerificationMail, generateOTP } = require("../util/otp.util");

const line = (s = "") => console.log(s);

(async () => {
    const recipient = process.argv[2];

    line("MEDICARE AI - email diagnostics");
    line("==============================");

    const status = getMailStatus();
    line(`Mode            : ${status.mode}`);
    line(`From            : ${status.from}`);
    line(`Gmail API       : ${status.gmail_api.configured ? "configured" : `NOT configured (missing: ${status.gmail_api.missing.join(", ")})`}`);
    line(`SMTP            : ${status.smtp.configured ? "configured" : "not configured (optional fallback)"}`);
    line();

    if (status.active.length === 0) {
        line("FAIL: no usable email provider. Fill in the Gmail variables in server/.env (see .env.example).");
        process.exit(1);
    }

    line("Checking credentials (no email is sent)...");
    const report = await verifyMailTransport();
    report.results.forEach((r) => {
        if (r.ok) {
            line(`  OK    ${r.provider}${r.scopes?.length ? `  (scopes: ${r.scopes.join(", ")})` : ""}`);
        } else {
            line(`  FAIL  ${r.provider}: ${r.error}`);
            if (r.hint) line(`        -> ${r.hint}`);
        }
    });

    if (!report.ok) {
        line();
        line("Email is NOT working. Fix the problem above, then run this command again.");
        process.exit(1);
    }

    if (recipient) {
        line();
        line(`Sending a test verification email to ${recipient} ...`);
        try {
            const result = await sendAccountVerificationMail(generateOTP(), recipient);
            line(`  SENT via ${result.provider} (id: ${result.messageId})`);
            line("  Check the inbox (and the spam folder).");
        } catch (err) {
            line(`  FAIL  ${err.code || ""} ${err.message}`);
            if (err.hint) line(`        -> ${err.hint}`);
            process.exit(1);
        }
    } else {
        line();
        line("Credentials are valid. To send a real test email run:");
        line("  npm run email:test -- you@example.com");
    }
})().catch((err) => {
    console.error("Unexpected error:", err);
    process.exit(1);
});
