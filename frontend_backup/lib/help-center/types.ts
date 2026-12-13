export type HelpRole = 'CLIENT' | 'FREELANCER'

export type HelpIconName =
  | 'Compass'
  | 'Briefcase'
  | 'ReceiptText'
  | 'FileSearch'
  | 'Scale'
  | 'FolderKanban'
  | 'Wallet'
  | 'ShieldCheck'
  | 'FilePlus2'
  | 'MessageSquareText'
  | 'Users'
  | 'Activity'
  | 'UserCircle2'
  | 'ArrowUpRight'

export interface HelpExampleBlock {
  title: string
  disclaimer: string
  items: { label: string; value: string }[]
}

export interface HelpArticle {
  id: string
  title: string
  description: string
  category: string
  keywords: string[]
  steps: string[]
  warnings?: string[]
  relatedArticles: string[]
  actionRoute?: string
  actionLabel?: string
  example?: HelpExampleBlock
}

export interface HelpCategory {
  id: string
  title: string
  description: string
  icon: HelpIconName
  articles: HelpArticle[]
}

export interface HelpFAQ {
  id: string
  question: string
  answer: string
  category: string
}

export interface HelpQuickAction {
  id: string
  title: string
  description: string
  href: string
  icon: HelpIconName
  note?: string
}

export interface HelpSupportContacts {
  generalEmail: string
  privacyEmail: string
  securityEmail: string
}

export interface HelpRoleConfig {
  role: HelpRole
  eyebrow: string
  heading: string
  description: string
  searchPlaceholder: string
  quickActions: HelpQuickAction[]
  categories: HelpCategory[]
  faqs: HelpFAQ[]
  supportTitle: string
  supportDescription: string
  contacts: HelpSupportContacts
}

