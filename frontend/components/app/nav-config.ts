import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FolderKanban,
  HelpCircle,
  LayoutGrid,
  MessageSquareText,
  Plus,
  PlusSquare,
  Settings,
  ShieldCheck,
  ToggleRight,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react'
import type { AuthRole } from '@/lib/auth-api'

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

export const ROLE_NAV: Record<AuthRole, NavItem[]> = {
  CLIENT: [
    { href: '/dashboard', label: 'Overview', icon: LayoutGrid },
    { href: '/dashboard/projects', label: 'My Projects', icon: FolderKanban },
    { href: '/dashboard/new', label: 'Create Project', icon: Plus },
    { href: '/dashboard/briefs', label: 'Project Briefs', icon: FileText },
    { href: '/dashboard/book-session', label: 'Book a Session', icon: CalendarDays },
    { href: '/dashboard/profile', label: 'My Profile', icon: User },
  ],
  FREELANCER: [
    { href: '/dashboard', label: 'Overview', icon: LayoutGrid },
    { href: '/dashboard/assigned', label: 'Assigned Projects', icon: FolderKanban },
    { href: '/dashboard/book-session', label: 'Book a Session', icon: CalendarDays },
    { href: '/dashboard/profile', label: 'My Profile', icon: User },
    { href: '/dashboard/availability', label: 'Availability', icon: ToggleRight },
  ],
  ADMIN: [
    { href: '/dashboard', label: 'Platform Overview', icon: LayoutGrid },
    { href: '/dashboard/admin#users', label: 'User Overview', icon: Users },
    { href: '/dashboard/admin#project-review', label: 'Project & Legacy Review', icon: ShieldCheck },
    { href: '/dashboard/book-session', label: 'Book a Session', icon: CalendarDays },
  ],
}

export const PAGE_TITLES: Record<string, string> = {
  '/dashboard': 'Overview',
  '/dashboard/new': 'Create a New Project Brief',
  '/dashboard/briefs': 'My Briefs',
  '/dashboard/book-session': 'Book a Session',
  '/dashboard/pending': 'Pending Approvals',
  '/dashboard/clarifications': 'Clarifications',
  '/dashboard/approved': 'Approved Briefs',
  '/dashboard/settings': 'Settings',
  '/dashboard/help': 'Help & Support',
  '/dashboard/projects': 'My Projects',
  '/dashboard/assigned': 'Assigned Projects',
  '/dashboard/profile': 'My Profile',
  '/dashboard/availability': 'Availability',
  '/dashboard/admin': 'Platform Administration',
}
