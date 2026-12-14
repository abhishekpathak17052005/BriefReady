'use client'

import { Printer } from 'lucide-react'
import {
  LegalPageHeader,
  LegalPageLayout,
  LegalSection,
} from '@/components/legal/legal-page'
import { Link } from '@/components/navigation/link'
import {
  AGREEMENT_INTRO,
  AGREEMENT_METADATA,
  AGREEMENT_SECTIONS,
  QUOTATION_TEMPLATE_ROWS,
  RECOMMENDED_MILESTONES,
  SCHEDULE_A_FIELDS,
  SCHEDULE_B_MILESTONES,
  SCHEDULE_C_FIELDS,
} from '@/lib/legal/project-agreement-content'

export default function ProjectAgreementPage() {
  const tocItems = [
    ...AGREEMENT_SECTIONS.map((s) => ({
      id: s.id,
      number: s.number,
      title: s.title,
    })),
    { id: 'schedule-a', number: 'A', title: 'Schedule A — Statement of Work' },
    { id: 'schedule-b', number: 'B', title: 'Schedule B — Quotation & Milestones' },
    { id: 'schedule-c', number: 'C', title: 'Schedule C — IP Assignment' },
    { id: 'schedule-d', number: 'D', title: 'Schedule D — Acceptance & Signatures' },
  ]

  return (
    <LegalPageLayout
      title={AGREEMENT_METADATA.title}
      description={AGREEMENT_METADATA.description}
      tocItems={tocItems}
      header={
        <LegalPageHeader
          eyebrow={AGREEMENT_METADATA.eyebrow}
          title={AGREEMENT_METADATA.heading}
          subtitle={AGREEMENT_METADATA.subtitle}
          meta={[
            { label: 'Agreement Reference', value: AGREEMENT_METADATA.agreementId },
            { label: 'Effective Date', value: AGREEMENT_METADATA.effectiveDate },
            { label: 'Project Name', value: AGREEMENT_METADATA.projectName },
            { label: 'Project Type', value: AGREEMENT_METADATA.projectType },
          ]}
          introParagraphs={AGREEMENT_INTRO.paragraphs}
        />
      }
      beforeContent={
        <section
          aria-labelledby="agreement-purpose-heading"
          className="mt-6 max-w-3xl rounded-2xl border border-primary/15 bg-secondary/45 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="agreement-purpose-heading" className="text-sm font-semibold text-primary">
              Purpose of this Agreement
            </h2>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/20 bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden"
            >
              <Printer className="size-3.5 text-primary" aria-hidden="true" />
              Print / Save PDF
            </button>
          </div>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-foreground/90">
            {AGREEMENT_INTRO.purposes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      }
    >
      {AGREEMENT_SECTIONS.map((section) => (
        <LegalSection
          key={section.id}
          id={section.id}
          number={section.number}
          title={section.title}
          intro={section.intro}
          paragraphs={section.paragraphs}
          bullets={section.bullets}
          subsections={section.subsections?.map((sub) => ({
            title: sub.title,
            body: [
              ...(sub.paragraphs ?? []),
              ...(sub.bullets ?? []).map((b) => (b.label ? `${b.label}: ${b.text}` : b.text)),
            ].join(' '),
          }))}
          callout={section.callout}
          highlighted={section.highlighted}
        >
          {section.id === 'quotation-and-pricing' && (
            <div className="mt-4 responsive-table overflow-hidden rounded-xl border border-border bg-card">
              <table role="table" className="w-full border-collapse text-left text-sm">
                <thead role="rowgroup" className="border-b border-border bg-muted/60 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="px-4 py-2.5">Pricing detail</th>
                    <th role="columnheader" scope="col" className="px-4 py-2.5">Agreed value</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="divide-y divide-border/80">
                  {QUOTATION_TEMPLATE_ROWS.map((row) => (
                    <tr role="row" key={row.label}>
                      <td role="cell" className="px-4 py-2.5 font-medium text-foreground">{row.label}</td>
                      <td role="cell" data-label="Agreed value" className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                        {row.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section.id === 'advance-and-milestones' && (
            <div className="mt-4 responsive-table overflow-hidden rounded-xl border border-border bg-card">
              <table role="table" className="w-full border-collapse text-left text-sm">
                <thead role="rowgroup" className="border-b border-border bg-muted/60 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <tr role="row">
                    <th role="columnheader" scope="col" className="px-4 py-2.5">Stage</th>
                    <th role="columnheader" scope="col" className="px-4 py-2.5 text-right">Payment</th>
                    <th role="columnheader" scope="col" className="px-4 py-2.5">Payment trigger</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="divide-y divide-border/80">
                  {RECOMMENDED_MILESTONES.map((row) => (
                    <tr role="row" key={row.stage}>
                      <td role="cell" className="px-4 py-2.5 font-medium text-foreground">{row.stage}</td>
                      <td role="cell" data-label="Payment" className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-primary">
                        {row.payment}
                      </td>
                      <td role="cell" data-label="Payment trigger" className="px-4 py-2.5 text-xs text-muted-foreground">{row.trigger}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </LegalSection>
      ))}

      {/* Schedule A */}
      <LegalSection id="schedule-a" number="A" title="Schedule A — Statement of Work">
        <dl className="mt-4 divide-y divide-border/80 rounded-xl border border-border bg-card">
          {SCHEDULE_A_FIELDS.map((field) => (
            <div
              key={field.label}
              className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <dt className="text-sm font-medium text-foreground">{field.label}</dt>
              <dd className="font-mono text-xs text-muted-foreground">{field.value}</dd>
            </div>
          ))}
        </dl>
      </LegalSection>

      {/* Schedule B */}
      <LegalSection id="schedule-b" number="B" title="Schedule B — Quotation and Payment Milestones">
        <p className="mt-3 text-sm font-semibold text-foreground">
          Total project fee: <span className="font-mono">₹[AMOUNT]</span>
        </p>
        <div className="mt-3 responsive-table overflow-hidden rounded-xl border border-border bg-card">
          <table role="table" className="w-full border-collapse text-left text-sm">
            <thead role="rowgroup" className="border-b border-border bg-muted/60 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <tr role="row">
                <th role="columnheader" scope="col" className="px-4 py-2.5">Milestone</th>
                <th role="columnheader" scope="col" className="px-4 py-2.5">Deliverable / trigger</th>
                <th role="columnheader" scope="col" className="px-4 py-2.5 text-right">Fee</th>
                <th role="columnheader" scope="col" className="px-4 py-2.5">Due date</th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border/80">
              {SCHEDULE_B_MILESTONES.map((row) => (
                <tr role="row" key={row.code}>
                  <td role="cell" className="px-4 py-2.5 font-mono text-xs font-semibold text-primary">{row.code}</td>
                  <td role="cell" data-label="Deliverable / trigger" className="px-4 py-2.5 text-xs text-foreground">{row.trigger}</td>
                  <td role="cell" data-label="Fee" className="px-4 py-2.5 text-right font-mono text-xs text-muted-foreground">
                    {row.fee}
                  </td>
                  <td role="cell" data-label="Due date" className="px-4 py-2.5 font-mono text-xs text-muted-foreground">{row.dueDate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="mt-4 divide-y divide-border/80 rounded-xl border border-border bg-card text-xs">
          <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:justify-between">
            <dt className="font-medium text-foreground">Payment method</dt>
            <dd className="font-mono text-muted-foreground">[BANK TRANSFER / UPI / OTHER]</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:justify-between">
            <dt className="font-medium text-foreground">Payment beneficiary</dt>
            <dd className="font-mono text-muted-foreground">[VERIFIED BENEFICIARY DETAILS]</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:justify-between">
            <dt className="font-medium text-foreground">Additional hourly rate</dt>
            <dd className="font-mono text-muted-foreground">₹[AMOUNT]</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:justify-between">
            <dt className="font-medium text-foreground">Approved non-cancellable expenses</dt>
            <dd className="font-mono text-muted-foreground">[DETAILS]</dd>
          </div>
          <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:justify-between">
            <dt className="font-medium text-foreground">Optional separately agreed cancellation amount</dt>
            <dd className="font-mono text-muted-foreground">₹[AMOUNT OR FORMULA, WITH REASONABLE BASIS]</dd>
          </div>
        </dl>
      </LegalSection>

      {/* Schedule C */}
      <LegalSection id="schedule-c" number="C" title="Schedule C — Intellectual Property Assignment">
        <p className="mt-3 text-sm text-muted-foreground">
          The parties must complete this schedule for any agreed copyright assignment.
        </p>
        <dl className="mt-4 divide-y divide-border/80 rounded-xl border border-border bg-card">
          {SCHEDULE_C_FIELDS.map((field) => (
            <div
              key={field.label}
              className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <dt className="text-sm font-medium text-foreground">{field.label}</dt>
              <dd className="font-mono text-xs text-muted-foreground">{field.value}</dd>
            </div>
          ))}
        </dl>
      </LegalSection>

      {/* Schedule D */}
      <LegalSection id="schedule-d" number="D" title="Schedule D — Acceptance and Signatures" highlighted>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-4">
            <h3 className="text-sm font-semibold text-foreground">Client declaration</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              I confirm that I have reviewed the scope, fee, payment milestones, cancellation
              conditions, intellectual property provisions, and responsibilities stated in this
              Agreement.
            </p>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div>
                <dt className="font-semibold text-foreground">Name</dt>
                <dd className="font-mono text-muted-foreground">[CLIENT NAME]</dd>
              </div>
              <div>
                <dt className="font-semibold text-foreground">Signature / Electronic Acceptance</dt>
                <dd className="font-mono text-muted-foreground">__________________</dd>
              </div>
              <div>
                <dt className="font-semibold text-foreground">Date and time</dt>
                <dd className="font-mono text-muted-foreground">__________________</dd>
              </div>
            </dl>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <h3 className="text-sm font-semibold text-foreground">Freelancer declaration</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              I confirm that I have reviewed the scope, fee, payment milestones, cancellation
              conditions, intellectual property provisions, and responsibilities stated in this
              Agreement.
            </p>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div>
                <dt className="font-semibold text-foreground">Name</dt>
                <dd className="font-mono text-muted-foreground">[FREELANCER NAME]</dd>
              </div>
              <div>
                <dt className="font-semibold text-foreground">Signature / Electronic Acceptance</dt>
                <dd className="font-mono text-muted-foreground">__________________</dd>
              </div>
              <div>
                <dt className="font-semibold text-foreground">Date and time</dt>
                <dd className="font-mono text-muted-foreground">__________________</dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs">
          <p className="font-medium text-foreground">
            Agreement status:{' '}
            <span className="font-mono text-muted-foreground">
              Pending / Accepted by Client / Accepted by Freelancer / Fully Executed
            </span>
          </p>
          <div className="flex flex-wrap gap-4 font-semibold text-primary">
            <Link href="/terms-of-use" className="hover:underline">
              Terms of Use
            </Link>
            <Link href="/privacy-ai" className="hover:underline">
              Privacy &amp; AI
            </Link>
            <Link href="/dashboard" className="hover:underline">
              Open Workspace
            </Link>
          </div>
        </div>
        <p className="mt-3 text-xs font-semibold text-primary">
          BriefReady — Clear scope. Fair payment. Accountable delivery.
        </p>
      </LegalSection>
    </LegalPageLayout>
  )
}
