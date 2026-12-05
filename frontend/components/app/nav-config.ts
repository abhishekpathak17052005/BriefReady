import {
  CheckCircle2,
  ClipboardCheck,
  FolderKanban,
  HelpCircle,
  LayoutGrid,
  MessageSquareText,
  PlusSquare,
  Settings,
  type LucideIcon,
} from 'lucide-react'

export type CountKey = 'all' | 'pending' | 'clarifications' | 'approved'

export interface NavItem {
  href: string
  label: string
  freelancerLabel?: string
  icon: LucideIcon
  count?: CountKey
}

export const MAIN_NAV: NavItem[] = [
  { href: '/dashboard', label: 'Overview', icon: LayoutGrid },
  { href: '/dashboard/new', label: 'New Project Brief', freelancerLabel: 'Audit a Request', icon: PlusSquare },
  { href: '/dashboard/briefs', label: 'My Briefs', freelancerLabel: 'Client Briefs', icon: FolderKanban, count: 'all' },
  { href: '/dashboard/pending', label: 'Pending Approvals', freelancerLabel: 'Awaiting Client', icon: ClipboardCheck, count: 'pending' },
  { href: '/dashboard/clarifications', label: 'Clarifications', icon: MessageSquareText, count: 'clarifications' },
  { href: '/dashboard/approved', label: 'Approved Briefs', freelancerLabel: 'Ready to Build', icon: CheckCircle2, count: 'approved' },
]

export const ACCOUNT_NAV: NavItem[] = [
  { href: '/dashboard/settings', label: 'Settings', icon: Settings },
  { href: '/dashboard/help', label: 'Help & Support', icon: HelpCircle },
]

export const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Overview',
  '/dashboard/new': 'Create a New Project Brief',
  '/dashboard/briefs': 'My Briefs',
  '/dashboard/pending': 'Pending Approvals',
  '/dashboard/clarifications': 'Clarifications',
  '/dashboard/approved': 'Approved Briefs',
  '/dashboard/settings': 'Settings',
  '/dashboard/help': 'Help & Support',
}
