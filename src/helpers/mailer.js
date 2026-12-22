import nodemailer from 'nodemailer';

let transporter;

function getTransporter() {
  if (transporter) return transporter;
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;

  const port = Number(process.env.SMTP_PORT || 587);
  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  return transporter;
}

export async function sendEmail({ to, subject, text, html, replyTo }) {
  const mailer = getTransporter();
  if (!mailer || !to) {
    console.warn('Mail skipped: SMTP configuration is incomplete.');
    return false;
  }

  try {
    await mailer.sendMail({
      from: { address: process.env.SMTP_USER, name: process.env.SMTP_FROM_NAME || 'Devex Solutions' },
      to,
      subject,
      text,
      ...(html ? { html } : {}),
      ...(replyTo ? { replyTo } : {}),
    });
    return true;
  } catch (error) {
    console.error('Mail delivery failed:', error.message);
    return false;
  }
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}
