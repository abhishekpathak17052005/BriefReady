import type {
  ClientProposalSummaryItem,
  ProjectRequestDetail,
  ProposalResumeTarget,
  ProposalSectionStep,
  ProposalWorkflowStateResponse,
  ProposalWorkflowStep,
} from '@/lib/clarification-api'

export type ResumableProposalInput =
  | ProposalWorkflowStateResponse
  | ClientProposalSummaryItem
  | ProjectRequestDetail

function isWorkflowState(
  input: ResumableProposalInput,
): input is ProposalWorkflowStateResponse {
  return 'resume_target' in input && 'first_incomplete_section' in input
}

function isSummaryItem(
  input: ResumableProposalInput,
): input is ClientProposalSummaryItem {
  return 'resume_target' in input && !('first_incomplete_section' in input)
}

/**
 * Centralized smart resume resolver for the client proposal & negotiation workflow.
 * Derives the exact next step and route from persisted backend state rather than
 * hardcoded client-side assumptions.
 */
export function getClientProposalResumeTarget(
  input: ResumableProposalInput,
): ProposalResumeTarget {
  if ((isWorkflowState(input) || isSummaryItem(input)) && input.resume_target?.path) {
    // Some backend resume targets still point at the freelancer/admin request
    // detail route. Clients must use the client proposal workspace route.
    if (/^\/dashboard\/project-requests\/[^/?#]+(?:[?#].*)?$/.test(input.resume_target.path)) {
      return {
        ...input.resume_target,
        path: `/dashboard/clarification-sessions/${encodeURIComponent(input.session_id)}/proposal/${encodeURIComponent(input.request_id)}`,
      }
    }
    return input.resume_target
  }

  const detail = input as ProjectRequestDetail
  const sessionId = encodeURIComponent(detail.session_id)
  const requestId = encodeURIComponent(detail.request_id)
  const basePath = `/dashboard/clarification-sessions/${sessionId}/proposal/${requestId}`
  const status = detail.status

  if (status === 'DRAFT') {
    const draft = detail.proposal_draft ?? {}
    const scopeDone = Boolean(draft.scope_reviewed)
    const budgetDone =
      typeof draft.budget_amount === 'number' &&
      draft.budget_amount > 0 &&
      Boolean(draft.currency)
    const timelineDone =
      Boolean(draft.estimated_duration) || Boolean(draft.target_completion_date)

    let section: ProposalSectionStep = 'scope'
    if (!scopeDone) section = 'scope'
    else if (!budgetDone) section = 'budget'
    else if (!timelineDone) section = 'timeline'
    else if (detail.active_section === 'review' || detail.current_step === 'review_proposal') {
      return {
        path: `${basePath}?step=review_proposal&section=review`,
        step: 'review_proposal',
        section: 'review',
        label: 'Review & Submit Proposal',
        description: 'Your proposal draft is complete and ready to send.',
      }
    } else {
      section =
        detail.active_section === 'scope' ||
        detail.active_section === 'budget' ||
        detail.active_section === 'timeline' ||
        detail.active_section === 'conditions'
          ? detail.active_section
          : 'conditions'
    }

    return {
      path: `${basePath}?step=proposal_details&section=${section}`,
      step: 'proposal_details',
      section,
      label: 'Continue Proposal',
      description: `Resume at the ${section} section.`,
    }
  }

  if (status === 'PENDING') {
    return {
      path: `${basePath}?step=freelancer_response`,
      step: 'freelancer_response',
      section: null,
      label: 'View Proposal Status',
      description: 'Proposal sent. Chat or schedule a meeting while awaiting response.',
    }
  }

  if (status === 'NEGOTIATING' || status === 'COUNTER_LIMIT_REACHED') {
    const latestOffer = detail.offers?.[0]
    const hasCounter =
      latestOffer &&
      latestOffer.sender_role === 'FREELANCER' &&
      latestOffer.decision_status === 'PENDING'
    if (status === 'COUNTER_LIMIT_REACHED') {
      return {
        path: `${basePath}?step=negotiation`,
        step: 'negotiation',
        section: null,
        label: 'Negotiation Limit Reached',
        description: 'Maximum 2 counter-offers reached. Accept final offer, choose another freelancer, or withdraw.',
      }
    }
    return {
      path: `${basePath}?step=negotiation`,
      step: 'negotiation',
      section: null,
      label: hasCounter ? 'Review Counter-Offer' : 'Resume Negotiation',
      description: hasCounter
        ? `Freelancer sent counter-offer v${latestOffer.version}.`
        : 'Continue negotiating terms with the freelancer.',
    }
  }

  if (status === 'READY_FOR_AGREEMENT') {
    if (detail.agreement_id) {
      return {
        path: `/dashboard/project-requests/${requestId}/agreement`,
        step: 'agreement',
        section: null,
        label: 'Open Project Agreement',
        description: 'Agreement draft is ready for review and signature.',
      }
    }
    return {
      path: `${basePath}?step=final_terms`,
      step: 'final_terms',
      section: null,
      label: 'Review Final Terms',
      description: 'Commercial terms agreed. Proceed to Phase 3 agreement.',
    }
  }

  if (status === 'ACCEPTED') {
    if (detail.agreement_id) {
      return {
        path: `/dashboard/agreements/${encodeURIComponent(detail.agreement_id)}`,
        step: 'agreement',
        section: null,
        label: 'View Executed Agreement',
        description: 'Agreement executed and project is active.',
      }
    }
    return {
      path: `${basePath}?step=final_terms`,
      step: 'final_terms',
      section: null,
      label: 'View Final Terms',
      description: 'Project terms accepted.',
    }
  }

  return {
    path: `${basePath}?step=summary`,
    step: 'summary',
    section: null,
    label: 'View Summary',
    description: `This project request is ${status.toLowerCase()}.`,
  }
}

export function formatWorkflowStatusBadge(workflowStatus?: string | null): {
  label: string
  tone: 'neutral' | 'emerald' | 'amber' | 'rose'
} {
  switch (workflowStatus) {
    case 'DRAFT_IN_PROGRESS':
      return { label: 'Draft In Progress', tone: 'neutral' }
    case 'READY_TO_SUBMIT':
      return { label: 'Ready to Submit', tone: 'emerald' }
    case 'AWAITING_FREELANCER':
      return { label: 'Awaiting Freelancer', tone: 'neutral' }
    case 'COUNTER_OFFER_RECEIVED':
      return { label: 'Counter-Offer Received', tone: 'amber' }
    case 'WAITING_FOR_FREELANCER':
      return { label: 'Waiting for Freelancer', tone: 'neutral' }
    case 'NEGOTIATION_IN_PROGRESS':
      return { label: 'Negotiation In Progress', tone: 'amber' }
    case 'COUNTER_LIMIT_REACHED':
      return { label: 'Negotiation Limit Reached', tone: 'amber' }
    case 'READY_FOR_AGREEMENT':
      return { label: 'Ready for Agreement', tone: 'emerald' }
    case 'EXECUTED':
      return { label: 'Agreement Executed', tone: 'emerald' }
    case 'REJECTED':
      return { label: 'Rejected', tone: 'rose' }
    case 'WITHDRAWN':
    case 'WITHDRAWN_BY_CLIENT':
      return { label: 'Withdrawn by Client', tone: 'neutral' }
    case 'FREELANCER_CHANGED':
      return { label: 'Freelancer Changed', tone: 'neutral' }
    case 'EXPIRED':
      return { label: 'Expired', tone: 'rose' }
    default:
      return { label: workflowStatus || 'In Progress', tone: 'neutral' }
  }
}

export function getAllowedStepsForStatus(
  status: ProjectRequestDetail['status'],
): ProposalWorkflowStep[] {
  switch (status) {
    case 'DRAFT':
      return ['proposal_details', 'review_proposal']
    case 'PENDING':
      return ['proposal_details', 'review_proposal', 'freelancer_response']
    case 'NEGOTIATING':
    case 'COUNTER_LIMIT_REACHED':
      return ['proposal_details', 'review_proposal', 'freelancer_response', 'negotiation']
    case 'READY_FOR_AGREEMENT':
    case 'ACCEPTED':
      return [
        'proposal_details',
        'review_proposal',
        'freelancer_response',
        'negotiation',
        'final_terms',
      ]
    default:
      return ['summary']
  }
}
