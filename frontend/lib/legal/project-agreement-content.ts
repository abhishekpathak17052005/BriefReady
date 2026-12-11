import type { LegalBulletItem } from '@/components/legal/legal-page'

export interface AgreementSection {
  id: string
  number: string
  title: string
  intro?: string
  paragraphs?: string[]
  bullets?: LegalBulletItem[]
  subsections?: Array<{
    title: string
    paragraphs?: string[]
    bullets?: LegalBulletItem[]
  }>
  callout?: string
  highlighted?: boolean
}

export const AGREEMENT_METADATA = {
  title: 'Client–Freelancer Project Services Agreement | BriefReady',
  description:
    'Standard BriefReady Client–Freelancer Project Services Agreement covering scope, quotation, milestone payments, cancellation, IP assignment, and electronic acceptance.',
  eyebrow: 'PROJECT AGREEMENT TEMPLATE',
  heading: 'Client–Freelancer Project Services Agreement',
  subtitle:
    'Standard agreement framework governing project scope, milestone payments, cancellations, intellectual property, and dispute resolution.',
  agreementId: '[PROJECT AGREEMENT ID]',
  effectiveDate: '[DATE]',
  projectName: '[PROJECT NAME]',
  projectType: '[WEBSITE / SOFTWARE / DESIGN / OTHER]',
} as const

export const AGREEMENT_INTRO = {
  paragraphs: [
    'This Project Services Agreement ("Agreement") establishes the rights, responsibilities, payment obligations, delivery conditions, cancellation rules, and dispute procedures between a client and a freelancer working on a project introduced, organised, or managed through BriefReady.',
    'The Agreement becomes effective when both parties accept it in writing or through an applicable electronic acceptance process.',
  ],
  purposes: [
    'The freelancer receives fair payment for work performed and resources committed.',
    'The client knows exactly what they are paying for.',
    'Neither party can arbitrarily change agreed project terms.',
    'Work cannot be used without the agreed payment and intellectual property conditions being satisfied.',
    'Cancellations, payment defaults, fraud, and disputes have a documented resolution process.',
  ],
} as const

export const QUOTATION_TEMPLATE_ROWS = [
  { label: 'Total project fee', value: '₹[AMOUNT]' },
  { label: 'Pricing method', value: 'Fixed price / Hourly / Daily' },
  { label: 'Advance payment', value: '₹[AMOUNT] or [PERCENTAGE]%' },
  { label: 'Intermediate milestone payments', value: '₹[AMOUNT]' },
  { label: 'Final payment', value: '₹[AMOUNT]' },
  { label: 'Estimated duration', value: '[NUMBER OF DAYS / WEEKS]' },
  { label: 'Revisions included', value: '[NUMBER]' },
  { label: 'Additional hourly rate', value: '₹[AMOUNT], if applicable' },
  { label: 'Applicable taxes', value: '[DETAILS]' },
  { label: 'Quotation validity', value: '[NUMBER] days' },
] as const

export const RECOMMENDED_MILESTONES = [
  {
    stage: 'Project initiation',
    payment: '40%',
    trigger: 'Before work commences',
  },
  {
    stage: 'Development milestone',
    payment: '30%',
    trigger: 'After the agreed design and core functionality are presented on a staging environment',
  },
  {
    stage: 'Final handover',
    payment: '30%',
    trigger:
      'Before final deployment, source-code transfer, or delivery of agreed handover materials',
  },
] as const

export const AGREEMENT_SECTIONS: AgreementSection[] = [
  {
    id: 'parties',
    number: '01',
    title: 'Parties to the Agreement',
    subsections: [
      {
        title: '1.1 Client',
        bullets: [
          { label: 'Full legal name', text: '[CLIENT NAME]' },
          { label: 'Business / Company name, if applicable', text: '[COMPANY NAME]' },
          { label: 'Address', text: '[CLIENT ADDRESS]' },
          { label: 'Email', text: '[CLIENT EMAIL]' },
          { label: 'Phone', text: '[CLIENT PHONE]' },
        ],
      },
      {
        title: '1.2 Freelancer',
        bullets: [
          { label: 'Full legal name', text: '[FREELANCER NAME]' },
          { label: 'Business / Agency name, if applicable', text: '[BUSINESS NAME]' },
          { label: 'Address', text: '[FREELANCER ADDRESS]' },
          { label: 'Email', text: '[FREELANCER EMAIL]' },
          { label: 'Phone', text: '[FREELANCER PHONE]' },
        ],
      },
    ],
    paragraphs: [
      'The client and freelancer are individually referred to as a "Party" and collectively as the "Parties".',
      'Both parties confirm that they are legally capable of entering into this Agreement and are authorised to accept its terms.',
    ],
  },
  {
    id: 'scope-of-work',
    number: '02',
    title: 'Project Description and Scope of Work',
    paragraphs: [
      '2.1 The client appoints the freelancer to perform the services described in the agreed Project Scope and Statement of Work ("SOW").',
      '2.2 The freelancer agrees to perform those services according to the agreed specifications, milestones, payment schedule, and delivery timeline.',
      '2.3 The SOW must clearly describe:',
    ],
    bullets: [
      { text: 'Project objectives and expected outcomes.' },
      { text: 'Features and functionality to be developed.' },
      { text: 'Technical requirements and platforms.' },
      { text: 'Deliverables and expected formats.' },
      { text: 'Design and development responsibilities.' },
      { text: 'Third-party integrations, where applicable.' },
      { text: 'Explicit exclusions from the project.' },
      { text: 'Estimated project timeline.' },
      { text: 'Testing, deployment, and handover requirements.' },
    ],
    callout:
      '2.4 Neither party is required to perform work outside the agreed scope unless both parties approve a written Change Request under Section 7. 2.5 AI-generated briefs or suggestions produced by BriefReady are not automatically a final contract scope. Both parties must review and expressly approve the agreed SOW.',
  },
  {
    id: 'quotation-and-pricing',
    number: '03',
    title: "Freelancer's Quotation and Project Pricing",
    highlighted: true,
    paragraphs: [
      '3.1 Before commencing the project, the freelancer shall submit a written quotation to the client.',
      '3.2 The quotation must disclose the pricing details below, and (3.3) specify whether the listed expenses are included or excluded:',
    ],
    bullets: [
      { text: 'Domain registration.' },
      { text: 'Website hosting and cloud infrastructure.' },
      { text: 'Paid APIs and third-party subscriptions.' },
      { text: 'Software licences.' },
      { text: 'Premium templates, fonts, images, or plugins.' },
      { text: 'Payment gateway charges.' },
      { text: 'Maintenance and ongoing support.' },
      { text: 'Other project-specific purchases.' },
    ],
    callout:
      '3.4–3.7 The freelancer may propose their own fee and schedule; the client may accept, reject, or negotiate before accepting. Once accepted, the agreed price cannot be changed unilaterally. Additional charges require an approved Change Request or written amendment.',
  },
  {
    id: 'advance-and-milestones',
    number: '04',
    title: 'Advance Payment and Mandatory Milestone Payments',
    highlighted: true,
    intro: 'This section is a fundamental condition of the Agreement.',
    paragraphs: [
      '4.1 The client shall pay the agreed advance before the freelancer is required to begin project work.',
      '4.2 Unless the parties agree to a different written schedule, the recommended payment structure is shown below (multi-phase projects may use Schedule B under 4.3).',
      '4.4 The freelancer is not required to start the next milestone until the payment due for the preceding milestone has been received.',
      '4.5–4.7 Payments must use the verified method and beneficiary details in the approved quotation or invoice; the freelancer shall acknowledge payment and provide an invoice/receipt where applicable; applicable GST or taxes follow each party’s legal obligations.',
      '4.8 The freelancer may stop or pause work if:',
    ],
    bullets: [
      { text: 'An agreed payment becomes overdue.' },
      { text: 'The client fails to provide required project information.' },
      { text: 'The client fails to provide access, materials, or approvals necessary for progress.' },
      { text: 'The client materially breaches this Agreement.' },
    ],
    callout:
      '4.9–4.10 Work deadlines extend by a reasonable period for unpaid invoices, missing client inputs, or client-requested changes. The freelancer must notify the client of an overdue payment and allow a reasonable opportunity to resolve it before termination, except where urgent suspension prevents misuse or security harm.',
  },
  {
    id: 'payment-and-work-protection',
    number: '05',
    title: 'Client Payment Protection and Freelancer Work Protection',
    paragraphs: [
      '5.1 The freelancer is entitled to compensation for work performed in accordance with the agreed scope, even when the client subsequently decides not to continue the project.',
      '5.2 The client acknowledges that the freelancer may reserve working hours, allocate development resources, purchase project-specific licences, engage approved subcontractors, and decline other opportunities based on the agreed project commitment.',
      '5.3 The client shall not demand substantial custom development, completed designs, production-ready source code, or other unpaid deliverables before the agreed payments are made.',
      '5.4 The freelancer shall not demand payment for work that was never performed, was not authorised, or is not supported by the agreed pricing and project terms.',
      '5.5 The freelancer shall maintain reasonable evidence of project progress, including relevant:',
    ],
    bullets: [
      { text: 'Work logs or time records, where applicable.' },
      { text: 'Milestone submissions.' },
      { text: 'Approved designs.' },
      { text: 'Staging previews.' },
      { text: 'Progress communications.' },
      { text: 'Approved additional expenses.' },
    ],
    callout:
      '5.6 Both parties agree that payments are linked to agreed work, milestones, and deliverables rather than an arbitrary claim of project completion percentage.',
  },
  {
    id: 'review-and-acceptance',
    number: '06',
    title: 'Work Progress, Review and Acceptance',
    paragraphs: [
      '6.1 The freelancer shall provide progress updates at the intervals agreed in the SOW.',
      '6.2 When a milestone is submitted, the client shall review it within five business days, unless another review period is agreed.',
      '6.3 The client must provide one consolidated list of material defects or deviations from the agreed SOW.',
      '6.4 The freelancer shall correct genuine defects that fall within the agreed scope without additional development charges.',
      '6.5 New features, design changes, additional pages, integrations, or functionality not included in the original SOW are treated as additional work.',
      '6.6 The freelancer is entitled to a reasonable opportunity to correct reported defects before the client claims non-performance.',
      '6.7 Minor preferences or subjective changes that do not amount to a failure to satisfy the agreed specifications shall not automatically justify withholding an otherwise due milestone payment.',
      '6.8 If the client does not provide feedback, approvals, or required material after reasonable reminders, the freelancer may pause the project and adjust the delivery timeline accordingly.',
      '6.9 Client silence shall not automatically mean that every final deliverable has been accepted, but it shall not eliminate payment obligations for work already completed and objectively evidenced under this Agreement.',
    ],
  },
  {
    id: 'scope-changes',
    number: '07',
    title: 'Scope Changes and Additional Work',
    paragraphs: ['7.1 Either party may request a change to the project scope. 7.2 A Change Request must describe:'],
    bullets: [
      { text: 'The requested change and why it is required.' },
      { text: 'Additional cost, if any, and revised timeline.' },
      { text: 'Changes to existing deliverables, milestones, or technical requirements.' },
    ],
    paragraphs2: [],
    callout:
      '7.3–7.6 The freelancer shall submit a revised quotation for additional work, and the client must approve the Change Request before the freelancer is required to perform it. No party may assume additional work is included merely because it relates to the same project. Approved Change Requests become part of the Agreement.',
  } as AgreementSection,
  {
    id: 'client-cancellation',
    number: '08',
    title: 'Client Cancellation or Project Abandonment',
    highlighted: true,
    intro: 'This section protects the freelancer when a client decides to stop a project after work has commenced.',
    paragraphs: [
      '8.1–8.2 The client may request cancellation by written notice. Cancellation does not automatically remove the client’s obligation to pay for completed work, work reasonably performed on an ongoing milestone, or approved non-cancellable project expenses.',
      '8.3 Where the client cancels for convenience (without alleging a material breach by the freelancer), the settlement equals: (A) full agreed price of completed/accepted milestones; (B) reasonable value of work in progress on an unfinished milestone (agreed sub-deliverables or documented hours × agreed hourly rate, capped at that milestone’s price); (C) approved non-cancellable expenses; and (D) any optional separately agreed cancellation amount disclosed in Schedule B (representing a genuine pre-estimate of loss, with no double recovery).',
      '8.4–8.7 The advance already paid is adjusted against Clause 8.3. Any outstanding balance is payable within seven calendar days; any excess advance is refundable within ten business days after reconciliation, supported by a reasonable progress breakdown.',
      '8.8 A client cannot avoid payment for work already performed simply by stating:',
    ],
    bullets: [
      { text: '"I have changed my mind" or "I no longer need this website."' },
      { text: '"I have found another freelancer" or "I no longer wish to spend this money."' },
      { text: '"Please stop working; I do not want the project anymore."' },
    ],
    callout:
      '8.9–8.10 Where the client abandons the project or remains unreachable for more than ten consecutive business days despite reasonable written reminders, the freelancer may suspend the project, issue a notice of intended termination, and calculate final settlement under this Section.',
  },
  {
    id: 'freelancer-cancellation',
    number: '09',
    title: 'Freelancer Cancellation or Failure to Deliver',
    paragraphs: [
      '9.1–9.2 The freelancer shall perform services with reasonable professional care and diligence and must not intentionally abandon the project after receiving payment without a valid reason.',
      '9.3–9.4 If the freelancer materially fails to perform an agreed obligation, the client shall provide written notice and allow a seven-calendar-day cure period (unless urgency requires shorter). If uncured, the client may terminate the Agreement.',
      '9.5 On termination caused by the freelancer’s unremedied material breach:',
    ],
    bullets: [
      { text: 'The client shall pay for completed and compliant work that remains accepted or usable under the Agreement.' },
      { text: 'The freelancer shall refund amounts received for services not performed after reconciliation.' },
      { text: 'The freelancer shall provide any paid-for deliverables the client is entitled to receive under Section 11.' },
    ],
    callout:
      '9.6–9.7 If the freelancer cannot continue due to illness, emergency, or force majeure, both parties shall discuss a pause, revised schedule, replacement resource, or settlement. The freelancer must not falsely claim completion or misrepresent progress.',
  },
  {
    id: 'non-payment',
    number: '10',
    title: 'Consequences of Non-Payment',
    paragraphs: [
      '10.1 If the client fails to make a payment by the agreed due date, the freelancer may issue a written payment reminder.',
      '10.2 If payment is not received within the stated reminder period, the freelancer may:',
    ],
    bullets: [
      { text: 'Pause development and stop further revisions or additional work.' },
      { text: 'Suspend access to unfinished staging work where reasonably necessary and permitted.' },
      { text: 'Withhold unpaid deliverables and source code.' },
      { text: 'Terminate the Agreement following notice and recover outstanding contractual amounts through lawful means.' },
    ],
    callout:
      '10.3–10.5 The freelancer shall not unlawfully access, damage, delete, disable, or hold hostage any live client system, domain, account, or data. The client must not use, reproduce, publish, deploy, sell, or distribute unpaid deliverables or unfinished work without the rights granted by this Agreement.',
  },
  {
    id: 'ownership-and-ip',
    number: '11',
    title: 'Ownership and Intellectual Property',
    highlighted: true,
    paragraphs: [
      '11.1 Each party retains ownership of intellectual property it owned before the project.',
      '11.2 The freelancer retains ownership of pre-existing tools, frameworks, reusable components, general know-how, development methods, and materials not exclusively created for the client.',
      '11.3 Subject to applicable law and Schedule C, ownership of agreed final project deliverables transfers to the client only after:',
    ],
    bullets: [
      { text: 'The relevant deliverables are identified.' },
      { text: 'All amounts due for those deliverables have been paid in full.' },
      { text: 'The required written intellectual property assignment has been executed, where applicable.' },
    ],
    callout:
      '11.4–11.9 Until payment and assignment conditions are satisfied, the client has only a limited right to review work for evaluation. Any copyright assignment must identify the work, rights, duration, territory, and consideration. Open-source and third-party materials remain subject to their own licences (disclosed by the freelancer). The client is responsible for rights to materials it provides. Portfolio display requires the client’s prior written permission unless agreed otherwise.',
  },
  {
    id: 'website-delivery-handover',
    number: '12',
    title: 'Website-Specific Delivery and Handover Rules',
    intro: 'Where the project involves website creation or software development, these conditions apply unless the SOW provides otherwise:',
    paragraphs: [
      '12.1–12.4 The SOW shall specify pages, features, responsive behaviour, integrations, and supported browsers/devices. The freelancer may demonstrate work on a staging environment. The client shall share credentials securely and remains responsible for domain, hosting, and third-party subscription charges assigned to the client.',
      '12.5 Final handover may include:',
    ],
    bullets: [
      { text: 'Final website files, source code, or repository access/transfer.' },
      { text: 'Deployment instructions and agreed administrator credentials.' },
      { text: 'Database, configuration, user, and warranty/maintenance documentation, where included.' },
    ],
    callout:
      '12.6–12.7 Final handover and IP transfer occur after payment and assignment conditions are satisfied. The freelancer shall not retain, misuse, or disclose client credentials or confidential information after the project ends.',
  },
  {
    id: 'fraud-and-misconduct',
    number: '13',
    title: 'Fraud, Misrepresentation and Unauthorised Conduct',
    intro: 'Both parties shall act honestly and in good faith.',
    subsections: [
      {
        title: '13.1 Client obligations',
        bullets: [
          { text: 'Do not create a false identity, impersonate another person, or order without genuine intent.' },
          { text: 'Do not obtain custom work through knowingly false payment promises or use unpaid drafts/code.' },
          { text: 'Do not dishonestly reverse/dispute legitimate payments or threaten/intimidate a freelancer.' },
        ],
      },
      {
        title: '13.2 Freelancer obligations',
        bullets: [
          { text: 'Do not misrepresent qualifications/portfolio or accept payment without intending to perform.' },
          { text: 'Do not submit plagiarised work, insert malicious/hidden code, or falsify milestones/invoices.' },
          { text: 'Do not misuse client credentials or demand unauthorised payments outside the agreed quotation.' },
        ],
      },
      {
        title: '13.3 Payment verification & 13.4 Fraud reporting',
        paragraphs: [
          'Changes in bank account, UPI ID, or beneficiary details must be confirmed via a previously verified channel and documented in writing. Never share passwords, OTPs, or private keys.',
          'Parties suspecting fraud should preserve communications, invoices, and receipts and notify the other party, the platform, or competent authorities.',
        ],
      },
    ],
  },
  {
    id: 'confidentiality',
    number: '14',
    title: 'Confidentiality and Data Protection',
    paragraphs: [
      '14.1–14.4 Both parties shall keep confidential project documents, credentials, commercial details, and personal data received through the project, use them solely for the project, avoid unauthorised disclosure, and take reasonable security precautions.',
      '14.5 On completion or termination, each party shall return or securely delete the other’s confidential information, subject to legal, accounting, and backup-retention obligations.',
    ],
  },
  {
    id: 'revisions-warranty-maintenance',
    number: '15',
    title: 'Revisions, Warranty and Maintenance',
    paragraphs: [
      '15.1–15.3 The agreed fee includes [NUMBER] rounds of revisions to correct deviations from the agreed specifications (not new scope). Additional revisions may be charged at ₹[RATE] per hour or under a separately approved quotation.',
      '15.4–15.6 The freelancer provides a [NUMBER]-day defect-correction warranty after final acceptance for defects attributable to the freelancer’s work against the agreed specifications (excluding third-party outages, client/third-party modifications, hosting failures, misuse, or new features). Ongoing maintenance requires a separate agreement unless included in the SOW.',
    ],
  },
  {
    id: 'force-majeure',
    number: '16',
    title: 'Force Majeure',
    paragraphs: [
      'Neither party is in breach for delays caused by events reasonably beyond their control (natural disasters, serious illness, government restrictions, widespread outages, major third-party disruptions), provided prompt notice is given.',
      'If the disruption continues for more than [30] consecutive days, either party may request termination and a fair settlement of completed work, work in progress, and approved expenses.',
    ],
  },
  {
    id: 'dispute-resolution',
    number: '17',
    title: 'Dispute Resolution',
    paragraphs: [
      '17.1–17.4 The parties shall first attempt good-faith written negotiation for at least fifteen calendar days (setting out the issue, evidence, and requested outcome), and may mutually attempt mediation before pursuing other lawful remedies.',
      '17.5–17.6 Nothing prevents urgent legal relief or approaching a competent authority. Subject to applicable law, courts at [CITY, STATE] have lawful jurisdiction.',
    ],
  },
  {
    id: 'termination-settlement',
    number: '18',
    title: 'Termination and Final Settlement',
    paragraphs: ['18.1 Either party may terminate in accordance with Sections 8 and 9. 18.2 Upon termination:'],
    bullets: [
      { text: 'Outstanding invoices become payable under the settlement calculation, and work stops except to protect data/systems.' },
      { text: 'Account access, confidentiality (Section 14), deliverables/IP (Section 11), and refunds/balances are settled within applicable periods.' },
    ],
    callout: '18.3 Accrued payment, confidentiality, and IP obligations survive termination.',
  },
  {
    id: 'relationship-with-briefready',
    number: '19',
    title: 'Relationship Between the Parties and BriefReady',
    paragraphs: [
      '19.1–19.2 The client and freelancer are independent contracting parties. BriefReady may provide tools for preparing, displaying, and recording agreements, quotations, milestones, communications, and approvals.',
      '19.3–19.5 Unless a separate written agreement states otherwise, BriefReady is not a party to this Agreement, does not hold funds in escrow, and does not guarantee payment, performance, quality, or dispute outcomes.',
    ],
  },
  {
    id: 'electronic-acceptance',
    number: '20',
    title: 'Electronic Acceptance and Agreement Records',
    paragraphs: [
      '20.1–20.2 The parties may sign physically or accept electronically in a manner that records agreement and identity, admissible as evidence subject to applicable law.',
      '20.3 The final accepted Agreement must identify both parties, the project and SOW, total price and payment schedule, cancellation/settlement terms, Agreement version, and date/time of acceptance by each party.',
      '20.4–20.5 Amendments must be recorded and accepted by both parties. Each party should retain copies of all accepted records.',
    ],
  },
  {
    id: 'governing-law',
    number: '21',
    title: 'Governing Law',
    paragraphs: [
      'This Agreement shall be governed by the laws of India, subject to applicable mandatory legal protections.',
      'Any unenforceable provision shall be interpreted or severed to the extent necessary without invalidating the remaining provisions.',
    ],
  },
  {
    id: 'final-declaration',
    number: '22',
    title: 'Final Declaration',
    intro: 'By accepting this Agreement, both parties confirm that:',
    bullets: [
      { text: 'They have reviewed the project scope, deliverables, total fee, payment schedule, and advance-payment terms.' },
      { text: 'They understand the cancellation, work-in-progress settlement, and unpaid-deliverable restrictions.' },
      { text: 'They had the opportunity to ask questions or negotiate, and voluntarily agree to perform their responsibilities.' },
    ],
  },
]

export const SCHEDULE_A_FIELDS = [
  { label: 'Project title', value: '[PROJECT NAME]' },
  { label: 'Project description', value: '[DESCRIPTION]' },
  { label: 'Client requirements', value: '[REQUIREMENTS]' },
  { label: 'Deliverables', value: '[DELIVERABLES]' },
  { label: 'Technologies / platform', value: '[TECH STACK]' },
  { label: 'Exclusions', value: '[EXCLUDED WORK]' },
  { label: 'Project start date', value: '[DATE]' },
  { label: 'Estimated completion', value: '[DATE]' },
  { label: 'Revision allowance', value: '[NUMBER]' },
  { label: 'Warranty period', value: '[NUMBER] days' },
  { label: 'Maintenance included', value: 'Yes / No' },
  { label: 'Client dependencies', value: '[CONTENT / ACCESS / APPROVALS]' },
] as const

export const SCHEDULE_B_MILESTONES = [
  { code: 'M1', trigger: 'Project initiation and confirmed advance', fee: '₹[AMOUNT]', dueDate: '[DATE]' },
  { code: 'M2', trigger: '[DESIGN / CORE FUNCTIONALITY / STAGING]', fee: '₹[AMOUNT]', dueDate: '[DATE / TRIGGER]' },
  { code: 'M3', trigger: '[TESTING / FINAL HANDOVER]', fee: '₹[AMOUNT]', dueDate: '[DATE / TRIGGER]' },
] as const

export const SCHEDULE_C_FIELDS = [
  { label: 'Identified work', value: '[DESCRIPTION OF SPECIFIC DELIVERABLES]' },
  { label: 'Rights being assigned', value: '[REPRODUCTION / DISTRIBUTION / ADAPTATION / COMMERCIAL USE / OTHER AGREED RIGHTS]' },
  { label: 'Territorial extent', value: '[TERRITORY / WORLDWIDE]' },
  { label: 'Duration', value: '[DURATION / FULL TERM OF COPYRIGHT, AS LEGALLY PERMITTED]' },
  { label: 'Assignment consideration', value: '₹[AMOUNT OR ALLOCATION WITHIN PROJECT FEE]' },
  { label: 'Assignment effective date', value: '[DATE AFTER REQUIRED PAYMENT AND EXECUTION]' },
  { label: 'Excluded freelancer background materials', value: '[DETAILS]' },
  { label: 'Third-party or open-source materials', value: '[DETAILS AND LICENCES]' },
] as const
