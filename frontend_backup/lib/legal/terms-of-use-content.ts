import type { LegalBulletItem, LegalSubsectionItem } from '@/components/legal/legal-page'

export interface TermsSection {
  id: string
  number: string
  title: string
  intro?: string
  paragraphs?: string[]
  bullets?: LegalBulletItem[]
  subsections?: LegalSubsectionItem[]
  callout?: string
  highlighted?: boolean
}

export const TERMS_METADATA = {
  title: 'Terms of Use | BriefReady',
  description:
    'Read the Terms of Use governing BriefReady accounts, AI-assisted project scoping, client-freelancer collaboration, content ownership, and platform access.',
  eyebrow: 'LEGAL',
  heading: 'Terms of Use',
  subtitle: 'The rules governing your use of BriefReady and its project collaboration services.',
  lastUpdated: '[DATE OF PUBLICATION]',
} as const

export const TERMS_INTRO = {
  paragraphs: [
    'These Terms of Use govern your access to and use of BriefReady, including its website, application, AI-powered project-scoping tools, project workspaces, clarification sessions, freelancer discovery features, and related services.',
    'By creating an account, accessing a workspace, accepting an invitation, or using BriefReady, you agree to these Terms. If you use BriefReady on behalf of a company or organisation, you confirm that you are authorised to accept these Terms on its behalf.',
    'Please read these Terms together with our Privacy & AI page and other applicable legal notices.',
  ],
} as const

export const TERMS_CONTACT = {
  legalEntity: '[LEGAL ENTITY NAME]',
  companyType: '[COMPANY / BUSINESS TYPE]',
  registeredAddress: '[REGISTERED ADDRESS]',
  supportEmail: '[SUPPORT EMAIL]',
  legalEmail: '[LEGAL EMAIL]',
  privacyEmail: '[PRIVACY EMAIL]',
  securityEmail: '[SECURITY EMAIL]',
  grievanceOfficer: '[GRIEVANCE OFFICER NAME]',
  grievanceEmail: '[GRIEVANCE EMAIL]',
  websiteUrl: '[WEBSITE URL]',
  cityState: '[CITY, STATE]',
  liabilityCap: '[LIABILITY CAP / FORMULA TO BE APPROVED BY LEGAL COUNSEL]',
} as const

export const TERMS_SECTIONS: TermsSection[] = [
  {
    id: 'who-we-are',
    number: '01',
    title: 'Who we are',
    paragraphs: [
      `BriefReady is operated by ${TERMS_CONTACT.legalEntity}, a ${TERMS_CONTACT.companyType} registered under the laws of India, with its registered office at: ${TERMS_CONTACT.registeredAddress}`,
      'In these Terms, "BriefReady", "we", "our", and "us" refer to the operator of the platform.',
    ],
    bullets: [
      { label: 'Contact', text: TERMS_CONTACT.supportEmail },
      { label: 'Privacy enquiries', text: TERMS_CONTACT.privacyEmail },
      { label: 'Security reports', text: TERMS_CONTACT.securityEmail },
    ],
  },
  {
    id: 'about-briefready',
    number: '02',
    title: 'About BriefReady',
    intro:
      'BriefReady is an AI-assisted project-scoping and collaboration platform designed to help clients, freelancers, agencies, and project teams organise project requirements before and during project execution. Depending on the features made available to you, the platform may provide:',
    bullets: [
      { text: 'Project description analysis and requirement extraction.' },
      { text: 'Classification of requirements as Confirmed, Unclear, or Missing.' },
      { text: 'AI-generated clarification questions and follow-up workflows.' },
      { text: 'Evidence-based requirement review and quote validation.' },
      { text: 'Structured project briefs, summaries, and deliverable suggestions.' },
      { text: 'Project workspaces and clarification sessions.' },
      { text: 'Freelancer profiles, discovery, assignment, and collaboration features.' },
      { text: 'Project messaging, notifications, and related management tools.' },
    ],
    paragraphs: ['Features may evolve, be modified, or become unavailable as BriefReady develops.'],
  },
  {
    id: 'eligibility-and-accounts',
    number: '03',
    title: 'Eligibility and accounts',
    intro:
      'You must be at least 18 years old and legally capable of entering into a binding agreement to create or use an account. When registering, you agree to:',
    bullets: [
      { text: 'Provide accurate and current information.' },
      { text: 'Maintain the confidentiality of your login credentials.' },
      { text: 'Keep your account information updated.' },
      { text: 'Notify us if you suspect unauthorised access.' },
      { text: 'Use your account only for lawful purposes.' },
    ],
    paragraphs: [
      'You are responsible for activities carried out through your account, except where applicable law provides otherwise.',
      'Accounts may have different roles, including Client, Freelancer, and Administrator. Your access to project information and platform functionality depends on your assigned role and applicable workspace permissions.',
      "You must not impersonate another person, create accounts using misleading information, or use another person's account without authorisation.",
    ],
  },
  {
    id: 'workspace-administrators',
    number: '04',
    title: 'Workspace administrators and invited users',
    intro:
      'Workspace administrators are responsible for managing their workspace, assigning appropriate roles, and controlling access to project information through the available platform features. When inviting clients, freelancers, employees, contractors, or other participants, you must:',
    bullets: [
      { text: 'Have a legitimate reason and appropriate authority to invite them.' },
      { text: 'Provide accurate contact information.' },
      { text: 'Explain the purpose of the invitation.' },
      { text: 'Ensure that any personal or confidential information shared with BriefReady may lawfully be provided for the intended purpose.' },
      { text: "Respect a participant's decision not to participate or continue collaborating." },
    ],
    paragraphs: [
      'Participants must use the information they receive only for legitimate project-related purposes and must respect the confidentiality and rights of other participants.',
    ],
  },
  {
    id: 'your-content-and-ownership',
    number: '05',
    title: 'Your content and ownership',
    highlighted: true,
    intro:
      '"Your Content" means information submitted, generated, communicated, or maintained through your use of BriefReady. It may include:',
    bullets: [
      { text: 'Project descriptions and objectives.' },
      { text: 'Requirements and supporting source text.' },
      { text: 'Clarification questions and answers.' },
      { text: 'Generated briefs and deliverable descriptions.' },
      { text: 'Project messages and collaboration information.' },
      { text: 'Profile details and professional information.' },
      { text: 'Other materials provided through supported platform features.' },
    ],
    paragraphs: [
      'You retain ownership of the content and intellectual property rights that you own.',
      'You grant BriefReady a limited, non-exclusive, worldwide permission to host, store, reproduce, process, display, transmit, and otherwise use Your Content only as reasonably necessary to operate and provide the platform, generate requested AI-assisted outputs, support project collaboration and workspace functionality, maintain platform security and reliability, provide customer support and troubleshoot issues, and meet applicable legal obligations.',
      'This permission does not transfer ownership of Your Content to BriefReady.',
      'You are responsible for ensuring that you have the necessary rights, permissions, and authority to submit or share Your Content. Do not submit confidential, personal, copyrighted, or third-party information unless you have the right to do so.',
    ],
  },
  {
    id: 'ai-assisted-features',
    number: '06',
    title: 'AI-assisted features and generated outputs',
    highlighted: true,
    intro:
      'BriefReady uses artificial intelligence to assist with project analysis, requirement extraction, classification, clarification workflows, and document generation. AI outputs may include:',
    bullets: [
      { text: 'Extracted project requirements.' },
      { text: 'Confirmed, Unclear, and Missing classifications.' },
      { text: 'Suggested clarification questions.' },
      { text: 'Potential project gaps and considerations.' },
      { text: 'Deliverable suggestions.' },
      { text: 'Project summaries and draft briefs.' },
      { text: 'Feasibility-related insights.' },
    ],
    paragraphs: [
      'These outputs are generated to assist users and may be incomplete, inaccurate, outdated, or unsuitable for a particular project.',
    ],
    subsections: [
      {
        title: 'Evidence and requirement classification',
        body: 'BriefReady may use automated checks to compare generated requirement quotations against the source information supplied to the platform. These checks are intended to reduce unsupported quotations. They do not guarantee that every requirement has been interpreted correctly or that every generated conclusion is factually accurate. A Missing requirement represents a potential information gap. It does not mean that a client has requested, approved, or committed to that functionality.',
      },
      {
        title: 'Human review and approval',
        body: 'You are responsible for reviewing AI-generated information before using it to make project decisions. AI-generated requirements, questions, briefs, and deliverables do not automatically become approved project commitments. Clients, freelancers, and authorised administrators must independently review and approve the scope, commercial terms, deadlines, and deliverables they agree to. BriefReady does not independently sign contracts, approve statements of work, or create binding agreements between project participants.',
      },
      {
        title: 'AI model improvements',
        body: 'BriefReady does not intend to use customer project content to train or fine-tune its own general-purpose AI models. Information sent to third-party AI providers is processed according to the applicable provider terms, account settings, and contractual arrangements described in our Privacy & AI notice.',
      },
    ],
  },
  {
    id: 'client-freelancer-responsibilities',
    number: '07',
    title: 'Client and freelancer responsibilities',
    highlighted: true,
    intro: 'BriefReady provides tools that support project discovery, scoping, and collaboration.',
    subsections: [
      {
        title: 'Clients are responsible for',
        body: 'Providing accurate project information; reviewing the requirements and project brief; communicating expectations and constraints; confirming budgets, deadlines, scope, and deliverables directly with the freelancer; obtaining appropriate rights to materials supplied for the project; and making final decisions about freelancer selection and project approval.',
      },
      {
        title: 'Freelancers are responsible for',
        body: 'Providing accurate profile and professional information; representing their experience and capabilities honestly; reviewing project requirements before accepting work; communicating availability, pricing, timelines, and limitations accurately; delivering services according to the agreement they make with the client; and respecting the confidentiality and intellectual property rights of clients.',
      },
      {
        title: 'Independent relationship',
        body: 'Clients and freelancers remain independent parties. Unless expressly agreed otherwise in a separate written agreement, BriefReady is not a party to the services contract between them and does not act as their employer, employee, legal agent, partner, or joint venture. BriefReady does not guarantee the quality, suitability, availability, performance, or conduct of any client or freelancer. Disputes relating to project delivery, payment, scope, revisions, deadlines, or contractual obligations must be resolved by the relevant parties, subject to any assistance explicitly offered by BriefReady.',
      },
    ],
  },
  {
    id: 'intellectual-property',
    number: '08',
    title: 'Intellectual property',
    intro:
      'BriefReady and its licensors retain ownership of the platform and its original intellectual property, including:',
    bullets: [
      { text: 'Software, source code, and technical architecture.' },
      { text: 'Platform branding, names, logos, and visual identity.' },
      { text: 'Website and application design.' },
      { text: 'Original templates and platform documentation.' },
      { text: 'Proprietary workflows and platform features.' },
    ],
    paragraphs: [
      'You may use the platform only as authorised under these Terms.',
      "You must not copy, distribute, reverse-engineer, resell, sublicense, or commercially exploit BriefReady's software or proprietary materials without our prior written permission, except where applicable law permits otherwise.",
    ],
    subsections: [
      {
        title: 'Ownership of project deliverables',
        body: 'Ownership of work produced by a freelancer for a client depends on the agreement between those parties and applicable law. BriefReady does not automatically transfer ownership of freelancer-created work, project documents, designs, code, or other deliverables. Clients and freelancers should document intellectual property ownership, licensing, usage rights, and transfer conditions in a separate agreement.',
      },
    ],
  },
  {
    id: 'acceptable-use',
    number: '09',
    title: 'Acceptable use',
    highlighted: true,
    intro: 'You must use BriefReady lawfully and responsibly. You must not:',
    bullets: [
      { text: "Violate applicable laws or another person's rights." },
      { text: 'Submit misleading, fraudulent, defamatory, or unlawful content.' },
      { text: 'Upload malicious code or attempt to compromise platform security.' },
      { text: "Access another user's account, workspace, or information without permission." },
      { text: 'Circumvent authentication, access controls, usage limits, or security mechanisms.' },
      { text: 'Harass, threaten, discriminate against, or unlawfully monitor other participants.' },
      { text: 'Submit sensitive personal information that is unnecessary for the project.' },
      { text: 'Use the platform to distribute spam, phishing messages, or harmful material.' },
      { text: 'Scrape, systematically extract, or misuse platform data.' },
      { text: 'Reverse-engineer, copy, or resell the platform without permission.' },
      { text: 'Interfere with platform availability or attempt unauthorised testing against production systems.' },
    ],
    paragraphs: [
      "You must not use BriefReady's AI features to generate or process content for unlawful, deceptive, or harmful purposes.",
      'We may investigate suspected violations and take appropriate action, including removing content, restricting functionality, suspending accounts, or terminating access where justified.',
    ],
  },
  {
    id: 'privacy-and-confidentiality',
    number: '10',
    title: 'Privacy and confidentiality',
    paragraphs: [
      'Your use of BriefReady is also governed by our Privacy & AI page and applicable Privacy Policy.',
      'We process information to operate the service, provide AI functionality, maintain security, and support project collaboration.',
      'Information may be processed by third-party technology providers as described in the relevant privacy notices.',
      'Access to project information depends on account roles, workspace permissions, assignments, and the features available in the application.',
      "You are responsible for ensuring that you do not disclose another participant's confidential information outside the authorised project context.",
      'BriefReady takes reasonable measures to protect information, but cannot guarantee that every online transmission, storage system, or communication will be completely secure.',
    ],
  },
  {
    id: 'fees-and-payments',
    number: '11',
    title: 'Fees and payments',
    paragraphs: [
      'Any charges for BriefReady subscriptions, premium features, or other paid services will be disclosed before you confirm a purchase.',
      'Where paid features are offered, the applicable pricing, billing period, taxes, renewal conditions, cancellation process, and refund conditions will be presented through the relevant pricing or checkout information. You are responsible for reviewing those terms before completing a transaction.',
      'Unless a specific feature or separate written agreement expressly states otherwise, BriefReady does not:',
    ],
    bullets: [
      { text: 'Hold client funds on behalf of freelancers.' },
      { text: 'Operate an escrow service.' },
      { text: 'Guarantee freelancer payment or client reimbursement.' },
      { text: 'Guarantee that either party will fulfil a separate commercial agreement.' },
    ],
    callout:
      'Payments made directly between clients and freelancers remain subject to their separate agreement. Nothing in this section removes rights or remedies that cannot lawfully be excluded.',
  },
  {
    id: 'third-party-services',
    number: '12',
    title: 'Third-party services',
    paragraphs: [
      'BriefReady may use third-party services and infrastructure to operate its platform, including AI providers, database services, email providers, hosting services, and optional integrations.',
      'Your use of third-party services may be subject to their own terms and privacy policies.',
      'BriefReady is not responsible for independent services, websites, or products that it does not operate.',
      'The availability or functionality of an integration may change if its provider changes, restricts, or discontinues the service.',
    ],
  },
  {
    id: 'availability-and-changes',
    number: '13',
    title: 'Availability and changes to the service',
    paragraphs: [
      'We aim to keep BriefReady available and functional, but do not guarantee uninterrupted or error-free operation.',
      'The platform may be temporarily unavailable because of maintenance, infrastructure problems, security incidents, third-party service failures, or other circumstances.',
      'We may introduce, change, suspend, or discontinue platform features where reasonably necessary for operational, security, legal, or product-development reasons.',
      'Where a significant change materially affects users, we will make reasonable efforts to provide appropriate notice. Nothing in this section limits any rights that cannot legally be restricted.',
    ],
  },
  {
    id: 'suspension-and-termination',
    number: '14',
    title: 'Suspension and termination',
    paragraphs: [
      'You may stop using BriefReady at any time.',
      `You may request account deletion by contacting ${TERMS_CONTACT.privacyEmail} or using an available account-management feature.`,
      'We may suspend, restrict, or terminate your access where:',
    ],
    bullets: [
      { text: 'You materially breach these Terms.' },
      { text: 'Your account is involved in fraud, abuse, or security risks.' },
      { text: 'You fail to comply with applicable law.' },
      { text: 'Continued access creates a material risk to other users or the platform.' },
      { text: 'We are legally required to restrict access.' },
      { text: 'We discontinue the relevant service.' },
    ],
    callout:
      'Where reasonably possible, we will provide notice and an opportunity to address the issue. When an account is terminated, personal information and project records will be handled in accordance with the Privacy Policy, applicable retention requirements, and any legal obligations. You should maintain independent copies of important agreements and project documents.',
  },
  {
    id: 'disclaimers',
    number: '15',
    title: 'Disclaimers',
    intro: 'BriefReady is a technology platform that assists with project scoping and collaboration. To the extent permitted by applicable law:',
    bullets: [
      { text: 'The platform is provided on an "as available" basis.' },
      { text: 'We do not guarantee that AI outputs will be complete or accurate.' },
      { text: 'We do not guarantee that a project brief captures every client requirement.' },
      { text: 'We do not guarantee the performance, suitability, or conduct of clients or freelancers.' },
      { text: 'We do not provide legal, financial, tax, or professional advice through generated outputs.' },
      { text: 'We do not guarantee that use of the platform will result in a successful project or commercial outcome.' },
    ],
    paragraphs: ['Users must apply their own judgement and obtain independent professional advice where appropriate.'],
  },
  {
    id: 'limitation-of-liability',
    number: '16',
    title: 'Limitation of liability',
    highlighted: true,
    paragraphs: [
      'To the maximum extent permitted by applicable law, BriefReady will not be liable for indirect, incidental, special, punitive, or consequential losses, including loss of profits, revenue, business opportunities, goodwill, or anticipated savings.',
      'BriefReady will not be responsible for losses arising from:',
    ],
    bullets: [
      { text: 'Decisions made solely on the basis of unreviewed AI-generated outputs.' },
      { text: 'Disputes between clients and freelancers.' },
      { text: 'Inaccurate information supplied by users.' },
      { text: "Unauthorised disclosure caused by a user's own actions." },
      { text: 'Independent third-party services.' },
      { text: 'Events outside our reasonable control.' },
    ],
    callout: `To the maximum extent permitted by law, our aggregate liability arising from the relevant service will be limited to ${TERMS_CONTACT.liabilityCap}. Nothing in these Terms excludes or limits any consumer right, statutory guarantee, or remedy that cannot lawfully be excluded or limited under applicable law.`,
  },
  {
    id: 'user-responsibility-for-claims',
    number: '17',
    title: 'Your responsibility for claims',
    intro:
      'To the extent permitted by applicable law, you agree to be responsible for claims, losses, and reasonable expenses arising directly from:',
    bullets: [
      { text: 'Your unlawful use of BriefReady.' },
      { text: "Your violation of another person's intellectual property or privacy rights." },
      { text: 'Your unauthorised submission or disclosure of content.' },
      { text: 'Your material breach of these Terms.' },
    ],
    paragraphs: [
      "This section does not apply to the extent a claim results from BriefReady's own unlawful conduct, negligence, or breach of a non-excludable legal obligation.",
    ],
  },
  {
    id: 'changes-to-terms',
    number: '18',
    title: 'Changes to these Terms',
    paragraphs: [
      'We may update these Terms to reflect changes in our services, business operations, legal obligations, or platform features.',
      'The latest version will be published on our website with an updated revision date.',
      'Where a change materially affects users, we will take reasonable steps to provide advance notice through the platform or the registered email address.',
      'Your continued use of BriefReady after revised Terms take effect indicates acceptance of the updated Terms, to the extent permitted by applicable law. Where a fresh acceptance is legally required, we will request it separately.',
    ],
  },
  {
    id: 'governing-law-and-disputes',
    number: '19',
    title: 'Governing law and disputes',
    paragraphs: [
      'These Terms are governed by the laws of India, subject to applicable mandatory legal protections.',
      `Courts at ${TERMS_CONTACT.cityState} will have jurisdiction over disputes arising from these Terms, subject to any non-excludable jurisdiction of consumer commissions or other statutory authorities.`,
      'We encourage users to contact us first so that concerns can be reviewed and, where possible, resolved informally.',
    ],
  },
  {
    id: 'general-provisions',
    number: '20',
    title: 'General provisions',
    paragraphs: [
      'If any part of these Terms is found invalid or unenforceable, the remaining provisions will continue to apply to the extent permitted by law.',
      'Our failure to enforce a provision does not mean that we waive our right to enforce it later.',
      'These Terms, together with the applicable Privacy Policy and other expressly incorporated legal notices, form the agreement governing your use of BriefReady.',
      'You may not transfer your rights or obligations under these Terms without our prior written permission, except where applicable law permits otherwise.',
    ],
  },
  {
    id: 'contact-and-grievances',
    number: '21',
    title: 'Contact and grievances',
    intro: 'For questions about these Terms, account access, or platform functionality, contact:',
  },
]
