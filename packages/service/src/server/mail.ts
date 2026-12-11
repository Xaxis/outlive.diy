import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomCode } from '../protocol/crypto.ts'

/**
 * The one message the service ever sends: a sign-in code, to the address the
 * reader typed a moment ago. The address is used for this send and not kept;
 * Resend, which delivers it, keeps its own delivery log, and the privacy page
 * says so.
 */

export interface CodeMail {
  to: string
  code: string
  /** A new address makes an account; a known one signs in. Only the mailbox owner sees which. */
  isNew: boolean
}

export interface Mailer {
  sendCode(mail: CodeMail): Promise<void>
}

export class MailFailed extends Error {}

/**
 * The site is named by its own host, so a self-hosted copy's mail names the
 * address the reader typed theirs into, and outlive.diy's says outlive.diy.
 */
function render({ code, isNew }: CodeMail, site: string) {
  const grouped = `${code.slice(0, 4)} ${code.slice(4)}`
  const purpose = isNew ? `make your ${site} account` : `sign in to ${site}`
  const subject = `${grouped} is your ${site} code`
  const text = [
    `Your code to ${purpose} is:`,
    '',
    `    ${grouped}`,
    '',
    'It works once, for ten minutes, in the browser that asked for it.',
    '',
    'If you did not ask for it, somebody typed your address. Nothing happens unless the code is entered, and you can ignore this.',
    '',
    `${site} never asks for seed words, keys or passwords, by email or anywhere else.`,
  ].join('\n')
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f5f2;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1d1b">
<div style="max-width:440px;margin:0 auto;background:#ffffff;border:1px solid #e3e1db;border-radius:10px;padding:28px">
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Your code to ${purpose} is:</p>
<p style="margin:0 0 20px;font-size:30px;letter-spacing:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600">${grouped}</p>
<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#4a4a46">It works once, for ten minutes, in the browser that asked for it.</p>
<p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#4a4a46">If you did not ask for it, somebody typed your address. Nothing happens unless the code is entered, and you can ignore this.</p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#6b6b66">${site} never asks for seed words, keys or passwords, by email or anywhere else.</p>
</div></body></html>`
  return { subject, text, html }
}

export function resendMailer(apiKey: string, from: string, site: string): Mailer {
  return {
    async sendCode(mail) {
      const { subject, text, html } = render(mail, site)
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `code-${randomCode(16)}`,
        },
        body: JSON.stringify({
          from,
          to: [mail.to],
          subject,
          text,
          html,
          // A different reference on every code, so a mail client does not
          // fold this one into the thread of the last and hide it.
          headers: { 'X-Entity-Ref-ID': randomCode(16) },
        }),
        signal: AbortSignal.timeout(10_000),
      }).catch((error: unknown) => {
        throw new MailFailed(String(error))
      })
      if (!response.ok) throw new MailFailed(`Resend answered ${response.status}.`)
    },
  }
}

/**
 * Mail written to a folder, for running locally or for one person running
 * their own copy who reads codes from a file. Never on Vercel: the config
 * refuses it.
 */
export function folderMailer(dir: string, site: string): Mailer {
  return {
    async sendCode(mail) {
      const { subject, text } = render(mail, site)
      await mkdir(dir, { recursive: true })
      const safe = mail.to.replace(/[^a-z0-9@.+-]/gi, '_')
      await writeFile(
        join(dir, `${Date.now()}-${safe}.txt`),
        `To: ${mail.to}\nSubject: ${subject}\n\n${text}\n`
      )
    },
  }
}

/** The name a mail calls the site by: its host, such as outlive.diy. */
export const siteName = (origin: string): string => new URL(origin).host

/** Mail kept in memory, for the tests to read codes out of. */
export function memoryMailer(): Mailer & { sent: CodeMail[] } {
  const sent: CodeMail[] = []
  return {
    sent,
    async sendCode(mail) {
      sent.push(mail)
    },
  }
}
