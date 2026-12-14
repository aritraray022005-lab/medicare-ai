
const ERROR_CODES = Object.freeze({
    NOT_CONFIGURED: "EMAIL_NOT_CONFIGURED",
    INVALID_RECIPIENT: "INVALID_RECIPIENT",
    AUTH_INVALID: "AUTH_INVALID",
    IP_BLOCKED: "IP_BLOCKED",
    QUOTA_EXCEEDED: "QUOTA_EXCEEDED",
    SENDER_REJECTED: "SENDER_REJECTED",
    TRANSIENT: "TRANSIENT"
});

class MailError extends Error {
    constructor(message, options = {}) {
        super(message);
        this.name = "MailError";
        this.code = options.code || ERROR_CODES.TRANSIENT;
        this.hint = options.hint || "";
    }
}

const readEnv = (name) => (process.env[name] || "").trim();

const isPlaceholder = (value) =>
    !value ||
    /^(your_|replace_|changeme|placeholder)/i.test(value) ||
    value.includes("your_brevo_api_key") ||
    value.includes("your_verified_sender_email");

const getBrevoConfig = () => ({
    apiKey: readEnv("BREVO_API_KEY"),
    from: readEnv("EMAIL_FROM"),
    fromName: readEnv("EMAIL_FROM_NAME") || "MEDCARE AI"
});

const getMailStatus = () => {
    const cfg = getBrevoConfig();
    const configured =
        !isPlaceholder(cfg.apiKey) &&
        !isPlaceholder(cfg.from);

    return {
        active: configured ? ["brevo"] : [],
        configured,
        provider: configured ? "brevo" : null
    };
};

const EMAIL_RE = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;
const REQUEST_TIMEOUT_MS = 20000;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const makeError = (message, code, hint) =>
    new MailError(message, { code, hint });

const classifyBrevoError = (status, data) => {
    const message = String(data?.message || data?.code || "Brevo request failed");
    const lower = message.toLowerCase();

    if (status === 401 && /ip address|unrecognised ip|unrecognized ip/.test(lower)) {
        return makeError(message, ERROR_CODES.IP_BLOCKED,
            "Check Brevo authorized IP settings.");
    }

    if (status === 401 || status === 403) {
        return makeError(message, ERROR_CODES.AUTH_INVALID,
            "Check your BREVO_API_KEY and Transactional Email permission.");
    }

    if (status === 402 || data?.code === "not_enough_credits") {
        return makeError(message, ERROR_CODES.QUOTA_EXCEEDED,
            "Check your Brevo account credits.");
    }

    if (status === 400 && /sender|email/.test(lower)) {
        return makeError(message, ERROR_CODES.SENDER_REJECTED,
            "Check that EMAIL_FROM is a verified Brevo sender.");
    }

    if (status >= 500 || status === 429) {
        return makeError(message, ERROR_CODES.TRANSIENT,
            "Brevo is temporarily unavailable. Retry later.");
    }

    return makeError(message, ERROR_CODES.TRANSIENT,
        "Check the Brevo response and email configuration.");
};

const buildRawMessage = async ({ from, to, subject, text, html }) => {
    const content = [
        `From: ${from}`,
        `To: ${to}`,
        `Subject: ${subject}`,
        "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=UTF-8",
        "",
        text || html || ""
    ].join("\r\n");

    return Buffer.from(content)
        .toString("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
};

const brevoRequest = async (path, options) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const response = await fetch(`https://api.brevo.com/v3${path}`, {
            ...options,
            signal: controller.signal
        });

        let data = {};
        try {
            data = await response.json();
        } catch (_) {
            data = {};
        }

        if (!response.ok) {
            throw classifyBrevoError(response.status, data);
        }

        return data;
    } finally {
        clearTimeout(timeout);
    }
};

const sendEmail = async (to, subject, text, html) => {
    const cfg = getBrevoConfig();

    if (!getMailStatus().configured) {
        throw makeError(
            "Brevo email configuration is missing.",
            ERROR_CODES.NOT_CONFIGURED,
            "Set BREVO_API_KEY and EMAIL_FROM."
        );
    }

    if (typeof to !== "string" || !EMAIL_RE.test(to.trim())) {
        throw makeError(
            "Invalid email recipient.",
            ERROR_CODES.INVALID_RECIPIENT,
            "Provide a valid recipient email address."
        );
    }

    const body = {
        sender: {
            name: cfg.fromName,
            email: cfg.from
        },
        to: [{ email: to.trim() }],
        subject: String(subject || ""),
        textContent: String(text || ""),
        ...(html ? { htmlContent: String(html) } : {})
    };

    const attempts = 3;
    let lastError;

    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            const result = await brevoRequest("/smtp/email", {
                method: "POST",
                headers: {
                    "accept": "application/json",
                    "content-type": "application/json",
                    "api-key": cfg.apiKey
                },
                body: JSON.stringify(body)
            });

            return {
                provider: "brevo",
                messageId: result.messageId || null
            };
        } catch (err) {
            lastError = err instanceof MailError
                ? err
                : makeError(
                    err.message || "Network error",
                    ERROR_CODES.TRANSIENT,
                    "Check network connectivity and retry."
                );

            if (
                lastError.code !== ERROR_CODES.TRANSIENT ||
                attempt === attempts
            ) {
                throw lastError;
            }

            const delay = Number(process.env.EMAIL_RETRY_DELAY_MS || 500) *
                Math.pow(2, attempt - 1);

            await sleep(delay);
        }
    }

    throw lastError;
};

const verifyMailTransport = async () => {
    const status = getMailStatus();

    if (!status.configured) {
        return {
            ok: false,
            configured: false,
            status,
            results: []
        };
    }

    // Configuration check only. Does not call /account or send an email.
    return {
        ok: true,
        configured: true,
        status,
        results: [{
            provider: "brevo",
            ok: true,
            message: "Configuration present; actual sending requires a test email."
        }]
    };
};

module.exports = {
    sendEmail,
    verifyMailTransport,
    getMailStatus,
    buildRawMessage,
    MailError,
    ERROR_CODES
};
