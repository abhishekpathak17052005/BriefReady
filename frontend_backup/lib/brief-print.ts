import type { ClarificationGeneratedBrief } from './clarification-api'

export function requestBriefPrint(): void {
  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    throw new Error('This browser does not provide printing.')
  }
  window.print()
}

export interface PrintableMissingInformation {
  requirement_id: string
  description: string
  status: 'unclear' | 'missing'
  reason: string
  skipped: boolean
  question_id: string | null
}

export function printableBriefData(brief: ClarificationGeneratedBrief) {
  const requirements = Array.isArray(brief.requirements) ? brief.requirements : []
  const missingRequirements = requirements.filter((item) => item.status === 'missing')
  const missingInformation: PrintableMissingInformation[] = Array.isArray(brief.missing_information)
    && brief.missing_information.length
    ? brief.missing_information
    : missingRequirements.map((item) => ({
      requirement_id: item.id,
      description: item.requirement,
      status: 'missing' as const,
      reason: item.reason,
      skipped: false,
      question_id: null,
    }))
  const created = new Date(brief.created_at)

  return {
    title: brief.brief?.title || 'Project brief',
    version: brief.brief_version,
    generatedDate: Number.isNaN(created.getTime()) ? brief.created_at : created.toLocaleDateString(),
    overview: brief.brief?.overview || '',
    originalRequest: brief.original_request || '',
    confirmedRequirements: requirements.filter((item) => item.status === 'confirmed'),
    unclearRequirements: requirements.filter((item) => item.status === 'unclear'),
    missingInformation,
    scope: brief.brief?.scope || '',
    deliverables: Array.isArray(brief.deliverables) ? brief.deliverables : [],
    acceptanceCriteria: Array.isArray(brief.brief?.acceptance_criteria) ? brief.brief.acceptance_criteria : [],
    outOfScope: Array.isArray(brief.out_of_scope) ? brief.out_of_scope : [],
    unresolvedDecisions: Array.isArray(brief.unresolved_decisions) ? brief.unresolved_decisions : [],
    clientAnswers: (brief.clarification_questions ?? []).filter(
      (item) => typeof item.answer === 'string' && item.answer.trim().length > 0,
    ),
  }
}
