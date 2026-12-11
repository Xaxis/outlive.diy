'use client'

import { href } from '@/lib/router.ts'
import { operator } from '@/lib/operator.ts'
import { OperatorNote } from '@/components/shell/OperatorNote.tsx'

/**
 * The terms, short enough to be read.
 *
 * A tool about custody of money has to say plainly who is responsible for the
 * money, and the answer is the person using it. This says that, and the few
 * other things that follow from how the program is built: it holds nothing,
 * sends a plan nowhere unless asked to, counts visits and nothing more, and
 * knows only what it is told.
 */
export function TermsView() {
  return (
    <main id="main" className="mx-auto w-full max-w-2xl px-5 py-12 lg:py-16">
      <p className="eyebrow mb-1">outlive.diy</p>
      <h1 className="display text-[2.25rem] leading-[1.08] sm:text-[2.75rem]">
        Terms of use and disclaimer
      </h1>
      <p className="mt-2 text-sm text-muted">
        Using outlive.diy means you accept these terms. If you do not, do not use it.
      </p>
      <OperatorNote className="mt-2 text-sm text-muted" />

      <dl className="mt-8 space-y-6 text-[0.9375rem] leading-relaxed">
        <Term title="You are responsible for your bitcoin">
          Every decision about your keys, backups, devices, places and people is yours, and so is
          everything that follows from it. outlive.diy, its authors, contributors, maintainers and
          anyone else associated with it are not responsible or liable for any loss, including loss
          of funds, theft, inaccessibility or any other damage, arising in any way from using the
          app, relying on it, or being unable to use it.
        </Term>
        <Term title="It is not advice">
          It is a model of a plan&apos;s structure. It does not know your real situation, cannot
          verify anything you tell it, and only knows the failures it has rules for. No findings
          means nothing it has a rule for, not that a plan is safe. Nothing here is financial,
          legal, tax or security advice. Take that from a qualified professional.
        </Term>
        <Term title="As is, without warranty">
          It is free software under the MIT license and is provided as is, without warranty of any
          kind, express or implied, including fitness for a particular purpose. It may contain
          mistakes. Check what it tells you before you act on it.
        </Term>
        <Term title="It holds nothing, and sends your plan only where you ask it to">
          It has no field for key material and refuses it where it recognises it. Never enter a
          seed, key, descriptor, address or passphrase anyway. It sends nothing about your plan of
          its own accord. If you enter your own Anthropic API key and ask Claude, the plan&apos;s
          structure and findings, without notes, go to Anthropic under your account and
          Anthropic&apos;s terms; Claude&apos;s answers are not this program&apos;s conclusions and
          may be wrong. If your browser has an AI agent, this page offers it tools that read and
          change your plan; what that agent sends elsewhere is up to it and you, not this program.
          Otherwise your plan stays in this browser or in files you save, and keeping those safe is
          up to you.
        </Term>
        <Term title="Your account, if you make one">
          An account is optional. It keeps the plans you choose to keep in it, sealed in your
          browser under a key the service does not hold, and lets assistants you connect, such as
          Claude or ChatGPT, work on them. It does not keep your email address, only a keyed hash of
          it;{' '}
          {operator
            ? 'whoever delivers the sign-in code for this copy may keep its own record of the delivery.'
            : 'Resend, which delivers the sign-in code, keeps its own record of the delivery.'}{' '}
          An assistant you connect can read, and if you allow it change, the plans in your account,
          and what it does with what it reads is between you and whoever runs it. Changes it makes
          are its suggestions, not this program&apos;s conclusions; check them. You can disconnect
          it, and delete the account and everything in it, at any time from the account page. The
          account page lists exactly what is kept.
        </Term>
        {operator ? (
          <Term title="Who runs this copy">
            This copy of outlive.diy is run by {operator.name}, on their own server, with their own
            database and their own sign-in mail. outlive.diy&apos;s authors have no part in running
            it and no access to it, and what {operator.name} keeps about requests to it is up to
            them. It counts no visits.
          </Term>
        ) : (
          <Term title="Counting visits">
            We count visits with our own privacy-friendly analytics, from overlook.technology. It
            sets no cookies and stores nothing on your device; your IP address is used only to make
            a daily anonymous count and is never stored. It sees which page of this site was opened,
            never your plan, and does not report links you follow or files you save. To opt out on
            this site, open any page with ?ov_ignore=1.
          </Term>
        )}
        <Term title="Names of products">
          Device and service names are used only so you can say what you own. No affiliation with,
          or endorsement by, any maker is implied.
        </Term>
        <Term title="Changes">
          {operator
            ? `These terms come with the outlive.diy software and may change with it. ${operator.name} may add terms of their own for this copy.`
            : 'These terms may change. The version published at outlive.diy is the one that applies.'}
        </Term>
      </dl>

      <p className="mt-10 border-t border-line pt-6 text-sm">
        <a href={href('home')} className="link">
          Back to outlive.diy
        </a>
      </p>
    </main>
  )
}

function Term({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="font-medium text-strong">{title}</dt>
      <dd className="mt-1 text-muted">{children}</dd>
    </div>
  )
}
