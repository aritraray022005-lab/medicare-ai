const crypto = require("crypto");
const mailService = require("../services/mail.service");

// =====================================================
// GENERATE OTP  (cryptographically secure, always 6 digits)
// =====================================================

const generateOTP = () => crypto.randomInt(100000, 1000000).toString();

// =====================================================
// SEND EMAIL
// Thin wrapper kept for backwards compatibility: the outbox worker and
// every controller import `sendEmail` from this module.
// =====================================================

const sendEmail = (to, subject, text, html) => mailService.sendEmail(to, subject, text, html);

/** Message that is safe to show to end users when delivery fails. */
const EMAIL_DELIVERY_FAILED_MSG =
    "We couldn't send the email right now. Please try again in a minute.";

// =====================================================
// EMAIL TEMPLATE
// Table based + inline styles so it renders the same in Gmail, Outlook and
// mobile clients.
// =====================================================

const escapeHtml = (value) =>
    String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

const renderOtpEmail = ({ title, heading, intro, otpCode, expiresInMinutes, ignoreNote }) => {
    const code = escapeHtml(otpCode);
    const year = new Date().getFullYear();

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f3fbfa;font-family:'Segoe UI',Tahoma,Geneva,Verdana,sans-serif;color:#1e293b;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3fbfa;padding:24px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2f1ef;border-radius:16px;overflow:hidden;">
        <tr>
          <td style="background:#0f8b83;padding:26px 24px;text-align:center;">
            <h1 style="margin:0;font-size:24px;line-height:1.2;color:#ffffff;letter-spacing:.02em;">MEDCARE AI</h1>
          </td>
        </tr>
        <tr>
          <td style="padding:32px 28px 8px 28px;line-height:1.6;font-size:15px;">
            <h2 style="margin:0 0 12px 0;font-size:20px;color:#0c2d33;">${escapeHtml(heading)}</h2>
            <p style="margin:0 0 8px 0;">Hello,</p>
            <p style="margin:0;">${escapeHtml(intro)}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:16px 28px;">
            <div style="background:#e3f7f4;border:1px dashed #0f8b83;border-radius:12px;padding:20px;text-align:center;">
              <div style="font-size:36px;font-weight:800;letter-spacing:8px;color:#0b6e68;font-family:'Courier New',monospace;">${code}</div>
              <div style="margin-top:8px;font-size:13px;color:#475569;">
                Valid for <strong>${escapeHtml(expiresInMinutes)} minutes</strong>. Never share this code with anyone.
              </div>
            </div>
          </td>
        </tr>
        <tr>
          <td style="padding:0 28px 28px 28px;line-height:1.6;font-size:14px;color:#475569;">
            <p style="margin:0 0 12px 0;">${escapeHtml(ignoreNote)}</p>
            <p style="margin:0;">Best regards,<br><strong style="color:#0c2d33;">The MEDCARE AI Team</strong></p>
          </td>
        </tr>
        <tr>
          <td style="background:#f8fafc;border-top:1px solid #e2f1ef;padding:18px 24px;text-align:center;font-size:12px;color:#8c9ba5;">
            <p style="margin:0 0 4px 0;">This is an automated security message. Please do not reply to this email.</p>
            <p style="margin:0;">&copy; ${year} MEDCARE AI. All rights reserved.</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
};

// =====================================================
// PASSWORD RESET EMAIL
// =====================================================

const sendResetPassMail = async (otpCode, userEmail, { expiresInMinutes = 10 } = {}) => {
    const subject = "🔒 Reset Your MEDCARE AI Password - OTP Verification";

    const text =
        `Your MEDCARE AI password reset OTP is ${otpCode}. It is valid for ${expiresInMinutes} minutes. ` +
        "If you did not request this, you can safely ignore this email.";

    const html = renderOtpEmail({
        title: "Reset Your Password",
        heading: "Password Reset Request",
        intro:
            "We received a request to reset the password associated with your MEDCARE AI account. Use the following OTP to continue.",
        otpCode,
        expiresInMinutes,
        ignoreNote: "If you did not request a password reset, you can safely ignore this email."
    });

    return sendEmail(userEmail, subject, text, html);
};

// =====================================================
// ACCOUNT VERIFICATION EMAIL
// =====================================================

const sendAccountVerificationMail = async (otpCode, userEmail, { expiresInMinutes = 10 } = {}) => {
    const subject = "🔒 Verify Your MEDCARE AI Account";

    const text =
        `Your MEDCARE AI verification code is ${otpCode}. It expires in ${expiresInMinutes} minutes. ` +
        "If you did not request this, you can safely ignore this email.";

    const html = renderOtpEmail({
        title: "Account Verification",
        heading: "Verify Your Account",
        intro:
            "Thank you for choosing MEDCARE AI. To complete your account verification, please use the OTP below.",
        otpCode,
        expiresInMinutes,
        ignoreNote: "If you did not request this verification, you can safely ignore this email."
    });

    return sendEmail(userEmail, subject, text, html);
};

// =====================================================
// EXPORTS
// =====================================================

module.exports = {
    generateOTP,
    sendEmail,
    sendResetPassMail,
    sendAccountVerificationMail,
    renderOtpEmail,
    EMAIL_DELIVERY_FAILED_MSG
};
