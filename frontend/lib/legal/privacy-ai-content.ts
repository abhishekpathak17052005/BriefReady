export interface PrivacyAiContactDetails {
  privacyEmail: string
  securityEmail: string
  grievanceContact: string
  legalEntity: string
  registeredAddress: string
  websiteUrl: string
}

export interface PrivacyAiProviderItem {
  provider: string
  purpose: string
  dataProcessed: string
  status: 'Active' | 'When configured' | 'Optional' | 'Disabled by default'
  statusNote: string
}

export interface PrivacyAiWorkflowStep {
  id: string
  label: string
  detail: string
}

export interface PrivacyAiRegionItem {
  label: string
  value: string
}

export interface PrivacyAiListItem {
  label?: string
  text: string
}

export interface PrivacyAiSection {
  id: string
  number: string
  title: string
  intro?: string
  paragraphs?: string[]
  bullets?: PrivacyAiListItem[]
  callout?: string
  subsections?: Array<{
    title: string
    body: string
  }>
}

export const PRIVACY_AI_METADATA = {
  title: 'Privacy & AI | BriefReady',
  description:
    'Learn how BriefReady uses AI, handles project information, works with service providers, and supports your privacy choices.',
  eyebrow: 'TRUST & TRANSPARENCY',
  heading: 'Privacy & AI',
  subtitle: 'How BriefReady uses your data and AI',
  effectiveDate: '[EFFECTIVE DATE]',
  lastUpdatedDate: '[LAST UPDATED DATE]',
} as const

export const PRIVACY_AI_INTRO = {
  paragraphs: [
    'BriefReady helps clients and freelancers turn project descriptions into clearer requirements, identify unanswered questions, and prepare structured project briefs.',
    'This page explains what information BriefReady handles, how AI assists with project scoping, which services may process your information, and what control people retain over project decisions.',
  ],
  principle:
    'Our principle: AI can help organise and interpret project information. It does not replace the people responsible for reviewing, correcting, approving, and delivering a project.',
} as const

export const PRIVACY_AI_WORKFLOW_STEPS: PrivacyAiWorkflowStep[] = [
  {
    id: 'input',
    label: 'Project Input',
    detail: 'Client submits plain-language project description',
  },
  {
    id: 'extraction',
    label: 'AI Requirement Extraction',
    detail: 'Google Gemini structures objectives, features, and constraints',
  },
  {
    id: 'classification',
    label: 'Confirmed / Unclear / Missing',
    detail: 'Requirements grouped by evidence and clarity',
  },
  {
    id: 'validation',
    label: 'Evidence Validation',
    detail: 'Quotes checked against source text; unsupported quotes downgraded',
  },
  {
    id: 'human-review',
    label: 'Human Review',
    detail: 'Client, freelancer, or admin reviews, edits, and decides',
  },
  {
    id: 'brief',
    label: 'Project Brief',
    detail: 'Human-reviewed scope and deliverables',
  },
]

export const PRIVACY_AI_PROVIDERS: PrivacyAiProviderItem[] = [
  {
    provider: 'Google Gemini',
    purpose:
      'Primary AI model for project analysis, requirement extraction, clarification workflows, and document generation.',
    dataProcessed:
      'Project descriptions, requirement text, clarification answers, and relevant project context included in an AI request.',
    status: 'Active',
    statusNote: 'Configured through the BriefReady FastAPI backend AI integration.',
  },
  {
    provider: 'MongoDB Atlas',
    purpose: 'Application database and persistent storage.',
    dataProcessed:
      'Account information, profiles, project briefs, clarification sessions, messages, and related records.',
    status: 'Active',
    statusNote: 'Primary application database.',
  },
  {
    provider: 'Resend',
    purpose: 'Transactional email, when configured and used.',
    dataProcessed: 'Recipient email addresses and information needed to deliver notifications.',
    status: 'When configured',
    statusNote: 'Active only when RESEND_API_KEY and sender configuration are set.',
  },
  {
    provider: 'Qdrant Cloud',
    purpose: 'Optional vector-search infrastructure, only when enabled and actually used by the application.',
    dataProcessed:
      'Embeddings and associated metadata or indexed content, depending on the retrieval implementation.',
    status: 'Optional',
    statusNote: 'Not active unless Qdrant credentials and retrieval flows are enabled in deployment.',
  },
  {
    provider: 'BERT-based completeness engine',
    purpose: 'Optional requirement-completeness analysis.',
    dataProcessed:
      'Requirement text processed by the configured inference environment when this feature is enabled.',
    status: 'Disabled by default',
    statusNote: 'Controlled by BERT_COMPLETENESS_ENABLED (false by default in example config).',
  },
]

export const PRIVACY_AI_PROVIDER_NOTE =
  'The exact AI model, service configuration, provider terms, and processing locations may change as the platform evolves. We will update this notice when a material change affects how information is handled.'

export const PRIVACY_AI_REGIONS: PrivacyAiRegionItem[] = [
  { label: 'Application database region', value: '[CONFIRM MONGODB ATLAS CLUSTER REGION]' },
  { label: 'AI processing region', value: '[CONFIRM GOOGLE GEMINI API PROCESSING CONFIGURATION]' },
  { label: 'Email service region', value: '[CONFIRM RESEND SERVICE CONFIGURATION]' },
  { label: 'Vector database region, if enabled', value: '[CONFIRM QDRANT REGION]' },
  { label: 'Application hosting region', value: '[CONFIRM PRODUCTION HOSTING REGION]' },
]

export const PRIVACY_AI_CONTACT: PrivacyAiContactDetails = {
  privacyEmail: '[PRIVACY EMAIL]',
  securityEmail: '[SECURITY EMAIL]',
  grievanceContact: '[GRIEVANCE OFFICER NAME AND EMAIL]',
  legalEntity: '[LEGAL ENTITY NAME]',
  registeredAddress: '[REGISTERED ADDRESS]',
  websiteUrl: '[WEBSITE URL]',
}

export const PRIVACY_AI_SECTIONS: PrivacyAiSection[] = [
  {
    id: 'what-ai-does',
    number: '01',
    title: 'What the AI assistant does',
    intro: 'BriefReady uses AI to help transform unstructured project information into a more useful project scope.',
    subsections: [
      {
        title: '1. It understands your project request',
        body: "When a user submits a project description, the AI analyses the supplied text to identify the project's objectives, features, requirements, constraints, and expected outcomes.",
      },
      {
        title: '2. It organises requirements',
        body: 'The system extracts individual requirements and groups them into Confirmed (supported by evidence in the submitted project information), Unclear (mentioned, but not sufficiently defined), and Missing (an important detail that has not yet been established). A missing requirement is a potential information gap—it is not a statement that the client has requested that feature.',
      },
      {
        title: '3. It identifies questions and scope gaps',
        body: 'BriefReady can generate clarification questions to help clients and freelancers resolve ambiguous or incomplete requirements. It can also identify potentially relevant deliverables and project considerations.',
      },
      {
        title: '4. It prepares project documents',
        body: 'The AI can assist in generating structured project briefs, summaries, deliverables, clarification prompts, and feasibility-related insights. These outputs are drafts for people to review.',
      },
      {
        title: '5. It checks supporting evidence',
        body: 'BriefReady includes an evidence-validation step that checks whether a generated requirement quote can be traced to the submitted source text. When a quote cannot be verified, the system can remove that unsupported evidence and downgrade the requirement from Confirmed to Unclear. This reduces unsupported AI claims, but it does not guarantee that every interpretation is correct.',
      },
    ],
  },
  {
    id: 'what-ai-does-not-decide',
    number: '02',
    title: 'What AI does not decide',
    intro: 'BriefReady is designed to assist project scoping and collaboration, not to replace human judgement.',
    bullets: [
      { text: 'AI does not independently approve a final project scope.' },
      { text: 'AI-generated requirements do not automatically become client-approved commitments.' },
      { text: 'AI suggestions do not establish that a client has requested a feature.' },
      { text: 'Users must review the brief, questions, and deliverables before relying on them.' },
      {
        text: "BriefReady is not intended to make decisions about a person's employment, credit eligibility, or access to essential services.",
      },
      {
        text: 'Clients, freelancers, and authorised project administrators remain responsible for the decisions they make using the platform.',
      },
    ],
    callout:
      'AI can be wrong. It may misunderstand context, overlook information, produce incomplete suggestions, or generate inaccurate content. Always review important outputs before approving or acting on them.',
  },
  {
    id: 'providers',
    number: '03',
    title: 'Which AI and technology providers process your data?',
    intro: 'BriefReady uses third-party services to operate its application and provide AI-assisted functionality.',
  },
  {
    id: 'ai-training',
    number: '04',
    title: 'Does BriefReady use your projects to train AI?',
    paragraphs: [
      'BriefReady does not intend to use customer project content to train or fine-tune its own general-purpose AI models.',
      'When project information is sent to an external AI provider, that provider processes the request under the applicable service terms, account settings, and contractual arrangements. Provider retention and model-training settings must be verified for the specific API account used by BriefReady.',
      'We do not claim that third-party providers have identical retention or data-use practices.',
    ],
  },
  {
    id: 'storage-and-processing',
    number: '05',
    title: 'Where your data is stored and processed',
    paragraphs: [
      'BriefReady uses MongoDB Atlas for application data storage. Google Gemini processes the information sent to its AI service. Other services, such as Resend and Qdrant, may process information when their integrations are enabled.',
      'The exact storage and processing regions depend on the production deployment, provider account, and service configuration. Before relying on a regional data-residency statement, check the actual production configuration. The relevant provider, region, and contractual details should be published here:',
    ],
    callout:
      'We will not describe BriefReady as storing or processing all information in a particular country unless that is verified.',
  },
  {
    id: 'access-control',
    number: '06',
    title: 'Who can see your information?',
    intro:
      'Access to project information depends on account roles, project assignments, workspace permissions, and the relevant application functionality. In general:',
    bullets: [
      { label: 'Clients', text: 'Can access information associated with their projects and workspace.' },
      {
        label: 'Freelancers',
        text: 'Can access project information made available to them through an assignment or authorised collaboration.',
      },
      {
        label: 'Project administrators',
        text: 'May have broader access to manage projects, assignments, and collaboration.',
      },
      {
        label: 'Service providers',
        text: 'BriefReady service providers may process information when necessary to provide hosting, database, email, AI, or other operational services.',
      },
    ],
    paragraphs: [
      'Do not assume that every participant can see every conversation or project record. Access should be governed by the permissions enforced by the application.',
      'Users should not upload confidential, personal, or third-party information unless they have the authority to share it for the intended project purpose.',
    ],
  },
  {
    id: 'data-collected',
    number: '07',
    title: 'What information does BriefReady collect?',
    intro: 'Depending on how you use the platform, BriefReady may process:',
    bullets: [
      {
        label: 'Account information',
        text: 'Name, email address, account role, authentication records, and account status.',
      },
      {
        label: 'Profile information',
        text: 'Professional details and information submitted to create or manage a client or freelancer profile.',
      },
      {
        label: 'Project information',
        text: 'Project descriptions, requirements, deliverables, clarification answers, generated briefs, feasibility-related information, and project status.',
      },
      {
        label: 'Collaboration information',
        text: 'Project messages, assignment records, notifications, and other information exchanged through platform features.',
      },
      {
        label: 'Technical information',
        text: 'Session identifiers, security-related records, request information, diagnostic data, and operational logs.',
      },
    ],
    paragraphs: [
      'We use this information to provide the platform, manage user accounts, support project collaboration, generate AI-assisted outputs, maintain security, troubleshoot issues, and improve the service.',
    ],
  },
  {
    id: 'data-retention',
    number: '08',
    title: 'How long we retain information',
    paragraphs: [
      'We retain information for as long as reasonably necessary to provide BriefReady, maintain project and account records, meet legitimate operational requirements, resolve disputes, and comply with applicable legal obligations.',
      'Information may remain in backups or security records for a period after deletion from active systems.',
      'The production retention schedule, including account deletion, project deletion, backup expiry, and security-log retention, should be published once those periods are configured and verified.',
    ],
    callout: `To request access, correction, or deletion of your information, contact: ${PRIVACY_AI_CONTACT.privacyEmail}`,
  },
  {
    id: 'cookies-security',
    number: '09',
    title: 'Cookies and application security',
    paragraphs: [
      'BriefReady uses authentication and CSRF-protection cookies to support secure sign-in and protect application requests.',
      'The platform may also process technical information needed to maintain sessions, prevent misuse, and diagnose operational problems.',
      'Any optional analytics, advertising, or other tracking technologies must be disclosed separately if introduced. We do not make a blanket claim that the platform is tracker-free without verifying the production website and its dependencies.',
      'We use security measures intended to protect information against unauthorised access, alteration, disclosure, and loss. No online service can guarantee absolute security.',
    ],
    callout: `For security concerns or vulnerability reports, contact: ${PRIVACY_AI_CONTACT.securityEmail}`,
  },
  {
    id: 'privacy-rights',
    number: '10',
    title: 'Your choices and privacy rights',
    intro: 'Depending on applicable law and the circumstances of processing, you may be able to:',
    bullets: [
      { text: 'Request information about personal data associated with you.' },
      { text: 'Request correction of inaccurate or incomplete information.' },
      { text: 'Request deletion where applicable.' },
      { text: 'Withdraw consent where processing is based on consent.' },
      { text: 'Raise a privacy concern or submit a grievance.' },
      { text: 'Exercise other rights available under applicable law.' },
    ],
    paragraphs: [
      `You can submit a request to: ${PRIVACY_AI_CONTACT.privacyEmail}`,
      'We may need to verify your identity before acting on a request. Some records may need to be retained where legally permitted or required.',
    ],
  },
  {
    id: 'contact',
    number: '11',
    title: 'Contact BriefReady',
    intro: 'For questions about privacy, AI processing, or your information, contact:',
    paragraphs: [
      'This page is a practical explanation of BriefReady’s data and AI practices. It should be read together with the full Privacy Policy, Terms & Conditions, and other applicable legal notices.',
    ],
  },
]
