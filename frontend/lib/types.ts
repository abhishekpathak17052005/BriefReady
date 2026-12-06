export type Role = 'client' | 'freelancer'

export type RequirementStatus = 'confirmed' | 'unclear' | 'missing'

export type BriefStatus = 'draft' | 'approved'

export type Period = 'this-month' | 'last-30' | 'all-time'

export interface Requirement {
  id: string
  text: string
  category: string
  status: RequirementStatus
  /** Exact quote from the client's source request. Missing requirements never have one. */
  evidence?: string
}

export interface Clarification {
  id: string
  question: string
  requirementId?: string
  answer?: string
}

export interface Deliverable {
  id: string
  label: string
  done: boolean
}

export interface Brief {
  id: string
  title: string
  description: string
  summary: string
  createdBy: Role
  createdAt: string
  status: BriefStatus
  requirements: Requirement[]
  clarifications: Clarification[]
  deliverables: Deliverable[]
}

export interface Profile {
  name: string
  role: Role
  email?: string
}

export interface DemoAccount {
  name: string
  email: string
  password: string
  role: Role
}
