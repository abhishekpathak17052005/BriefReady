export type HelpCategoryId =
  | 'getting-started'
  | 'creating-briefs'
  | 'requirements-evidence'
  | 'clarification-sessions'
  | 'collaboration'
  | 'troubleshooting'

export interface HelpCategory {
  id: HelpCategoryId
  title: string
  description: string
  icon:
    | 'Compass'
    | 'FilePlus2'
    | 'FileSearch'
    | 'MessageSquareText'
    | 'Users'
    | 'Wrench'
}

export interface HelpArticle {
  id: string
  slug: string
  title: string
  description: string
  category: HelpCategoryId
  keywords: string[]
  content: {
    summary: string
    steps?: string[]
    notes?: string[]
    actionLabel?: string
    actionHref?: string
  }
}

export interface HelpFaqItem {
  id: string
  question: string
  answer: string
  linkLabel?: string
  linkHref?: string
}

export interface HelpQuickStartStep {
  number: string
  title: string
  description: string
}

export const HELP_CENTER_METADATA = {
  title: 'Help Center | BriefReady',
  description:
    "Find guides, answers, and troubleshooting help for BriefReady's AI-powered project scoping and client-freelancer collaboration platform.",
  eyebrow: 'BRIEFREADY SUPPORT',
  heading: 'How can we help you?',
  subtitle: 'Quick answers, core workflows, and direct ways to reach us.',
  searchPlaceholder: 'Search for help with briefs, requirements, clarification sessions...',
} as const

export const HELP_SUPPORT_CONTACTS = {
  supportEmail: '[SUPPORT EMAIL]',
  privacyEmail: '[PRIVACY EMAIL]',
  securityEmail: '[SECURITY EMAIL]',
} as const

export const HELP_QUICK_START_STEPS: HelpQuickStartStep[] = [
  {
    number: '01',
    title: 'Create your brief',
    description: "Start a new project and paste the client's original request.",
  },
  {
    number: '02',
    title: 'Analyse requirements',
    description: 'BriefReady separates requirements into Confirmed, Unclear, and Missing.',
  },
  {
    number: '03',
    title: 'Resolve questions',
    description: 'Answer clarification questions to fill in missing scope details.',
  },
  {
    number: '04',
    title: 'Review and finalise',
    description: 'Edit requirements, check supporting quotes, and export your brief.',
  },
]

export const HELP_CATEGORIES: HelpCategory[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    description: 'Account types, workspace navigation, and core roles.',
    icon: 'Compass',
  },
  {
    id: 'creating-briefs',
    title: 'Creating Briefs',
    description: 'Submit requests, edit generated drafts, and export PDFs.',
    icon: 'FilePlus2',
  },
  {
    id: 'requirements-evidence',
    title: 'Requirements & Evidence',
    description: 'Confirmed, Unclear, and Missing labels and quote checks.',
    icon: 'FileSearch',
  },
  {
    id: 'clarification-sessions',
    title: 'Clarification Sessions',
    description: 'Answer questions and resolve open scope decisions.',
    icon: 'MessageSquareText',
  },
  {
    id: 'collaboration',
    title: 'Collaboration & Chat',
    description: 'Assign freelancers, share briefs, and message in project chat.',
    icon: 'Users',
  },
  {
    id: 'troubleshooting',
    title: 'Troubleshooting',
    description: 'Fix slow generation, sync retries, or access issues.',
    icon: 'Wrench',
  },
]

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: 'gs-what-is',
    slug: 'what-is-briefready',
    title: 'What is BriefReady & how Client vs Freelancer accounts work',
    description: 'Understand the scoping workflow and role permissions.',
    category: 'getting-started',
    keywords: ['overview', 'client', 'freelancer', 'roles', 'account'],
    content: {
      summary:
        'Clients create project briefs, answer clarification questions, and invite or assign freelancers. Freelancers review confirmed scope, inspect feasibility, mark delivery phases complete, and message the client.',
      steps: [
        'Sign up as a Client or Freelancer at /sign-up.',
        'Use the left sidebar to switch between Projects, Invitations, and Profile.',
      ],
      actionLabel: 'Go to Sign up',
      actionHref: '/sign-up',
    },
  },
  {
    id: 'gs-workspace',
    slug: 'understanding-the-workspace',
    title: 'Navigating the dashboard, notifications, and chat',
    description: 'Where to find project lists, alerts, and assigned project chat.',
    category: 'getting-started',
    keywords: ['workspace', 'sidebar', 'topbar', 'notifications', 'chat'],
    content: {
      summary:
        'Your active projects live in the sidebar. The top bar houses the notification bell and the chatbox icon for messaging assigned collaborators.',
    },
  },
  {
    id: 'cb-create-edit',
    slug: 'create-and-edit-a-brief',
    title: 'How to create and edit a project brief',
    description: 'Submit a client request, refine the generated PRD, and save changes.',
    category: 'creating-briefs',
    keywords: ['create brief', 'new project', 'edit', 'prd', 'save'],
    content: {
      summary:
        'Paste your client request into Create Project (/dashboard/new) to start a clarification session, then generate and edit your structured PRD brief.',
      steps: [
        'Include goals, target users, key features, and any timeline or budget constraints.',
        'After generating the brief, click Edit draft to refine narrative fields or deliverables.',
      ],
      actionLabel: 'Create your first brief',
      actionHref: '/dashboard/new',
    },
  },
  {
    id: 'cb-export',
    slug: 'export-or-print-a-brief',
    title: 'How to print or export a brief as PDF',
    description: 'Save a clean formatted copy of your saved project brief.',
    category: 'creating-briefs',
    keywords: ['export', 'pdf', 'print', 'download'],
    content: {
      summary:
        'Save any unsaved draft edits first, then click Print or Download PDF in the PRD brief toolbar and choose Save as PDF.',
    },
  },
  {
    id: 're-classification',
    slug: 'confirmed-unclear-missing-explained',
    title: 'Confirmed, Unclear, and Missing requirements explained',
    description: 'How BriefReady classifies scope and validates source quotes.',
    category: 'requirements-evidence',
    keywords: ['confirmed', 'unclear', 'missing', 'quote validation', 'evidence'],
    content: {
      summary:
        'Confirmed items have a verified quote in your source text. Unclear items need more detail (or failed quote verification). Missing items highlight potential gaps—not approved client requests.',
      notes: [
        'Unsupported AI quotes are removed and downgraded from Confirmed to Unclear automatically.',
      ],
    },
  },
  {
    id: 'cs-answering',
    slug: 'responding-to-clarification-questions',
    title: 'How to answer or skip clarification questions',
    description: 'Record answers, handle follow-ups, and track open scope items.',
    category: 'clarification-sessions',
    keywords: ['clarification', 'answer', 'skip', 'questions', 'unresolved'],
    content: {
      summary:
        'Pick suggested options or enter a custom answer and click Save answer. Optional questions can be skipped and revisited later.',
    },
  },
  {
    id: 'co-assign-chat',
    slug: 'assigning-freelancers-and-project-chat',
    title: 'Assigning freelancers & using project chat',
    description: 'Invite collaborators and message directly from the top bar.',
    category: 'collaboration',
    keywords: ['assign', 'invitation', 'chat', 'chatbox', 'message', 'freelancer'],
    content: {
      summary:
        'Invite freelancers from Find Freelancers or your project workspace. Once assigned, both the client and freelancer can message each other using the chatbox icon in the top bar.',
    },
  },
  {
    id: 'ts-ai-and-sync',
    slug: 'troubleshooting-ai-errors-and-sync',
    title: 'Troubleshooting AI errors, slow generation, or unsaved answers',
    description: 'Quick recovery steps when an AI call or save fails.',
    category: 'troubleshooting',
    keywords: ['error', 'slow', 'timeout', 'retry', 'sync', 'not saving'],
    content: {
      summary:
        'Your entered text is preserved automatically if a save fails. Use the inline Retry button or refresh after a short pause.',
      steps: [
        'If an AI error persists, note the page, exact error message, steps taken, and reproducibility.',
        'Never share passwords, API keys, or session tokens in a support message.',
      ],
    },
  },
  {
    id: 'ts-access-login',
    slug: 'troubleshooting-login-and-project-access',
    title: 'Login, session, or missing project access',
    description: 'Check cookies, active role, and invitation acceptance.',
    category: 'troubleshooting',
    keywords: ['login', 'session', '401', 'missing project', 'freelancer access'],
    content: {
      summary:
        'Ensure browser cookies are enabled and sign in with the expected Client or Freelancer account. Freelancers only see projects once an invitation is accepted or they are assigned.',
      actionLabel: 'Go to Sign in',
      actionHref: '/sign-in',
    },
  },
]

export const HELP_FAQS: HelpFaqItem[] = [
  {
    id: 'faq-invent',
    question: 'Does BriefReady invent project requirements?',
    answer:
      'No. BriefReady analyses the information provided by users. Unstated details are flagged as Missing potential gaps rather than confirmed client requests.',
  },
  {
    id: 'faq-classification',
    question: 'What is the difference between Confirmed, Unclear, and Missing?',
    answer:
      'Confirmed requirements have supporting evidence in your input. Unclear requirements need more detail. Missing requirements are potential information gaps not yet established.',
  },
  {
    id: 'faq-edit',
    question: 'Can I edit the generated project brief?',
    answer:
      'Yes. Authorised clients and administrators can edit supported brief fields, deliverables, and acceptance criteria directly in the workspace.',
  },
  {
    id: 'faq-contract',
    question: 'Does BriefReady automatically create a binding contract?',
    answer:
      'No. A generated brief is a structured draft for human review. Clients and freelancers must separately agree on commercial and contractual terms.',
  },
  {
    id: 'faq-privacy',
    question: 'Where can I find information about privacy and AI?',
    answer:
      'Visit the Privacy & AI page for details on Google Gemini, MongoDB Atlas, data handling, and privacy requests.',
    linkLabel: 'Open Privacy & AI',
    linkHref: '/privacy-ai',
  },
]
