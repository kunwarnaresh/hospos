// Sending email through any provider that offers SMTP.
import nodemailer from 'nodemailer';

export interface Email { to: string; subject: string; text: string }
export type SendMail = (email: Email) => Promise<void>;

export function createMailer(smtpUrl: string | null, from: string): SendMail {
  if (!smtpUrl) {
    // Development only (production refuses to start without SMTP_URL): the link is read from the terminal.
    return async ({ to, subject, text }) => {
      console.log(`\n--- Email NOT sent (SMTP_URL is not set) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n---\n`);
    };
  }
  const transport = nodemailer.createTransport({
    url: smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
  });
  return async ({ to, subject, text }) => {
    // An address object, so the recipient is never read as a list of several.
    await transport.sendMail({ from, to: { name: '', address: to }, subject, text });
  };
}
