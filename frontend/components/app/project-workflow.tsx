import { Check, ArrowRight } from 'lucide-react'
import * as ReactRouterDom from 'react-router-dom'
import { Link } from '@/components/navigation/link'
import { cn } from '@/lib/utils'

const PROJECT_WORKFLOW_STEPS = [
  'Describe project',
  'Clarification',
  'Project brief',
  'Feasibility',
  'Find freelancer',
  'Cost approval',
] as const

export function ProjectWorkflowProgress({
  activeStep,
  onFindFreelancer,
  costApprovalComplete = false,
}: {
  activeStep: number
  onFindFreelancer?: () => void
  costApprovalComplete?: boolean
}) {
  const params = ReactRouterDom.useParams()
  const sessionId = params.sessionId ? encodeURIComponent(params.sessionId) : null
  const sessionBase = sessionId ? `/dashboard/clarification-sessions/${sessionId}` : null
  const stepHrefs: Array<string | null> = [
    sessionBase ? null : '/dashboard/new',
    sessionBase,
    sessionBase ? `${sessionBase}/brief` : null,
    sessionBase ? `${sessionBase}/feasibility` : null,
    sessionBase ? `${sessionBase}/assign-freelancers` : null,
    sessionBase ? `${sessionBase}/cost-estimate` : null,
  ]
  return (
    <nav aria-label="Project setup progress" className="glass-panel overflow-x-auto rounded-xl border p-3">
      <div className="flex items-center justify-between gap-4">
        <ol className="flex min-w-[680px] flex-1 items-center gap-2 sm:min-w-0 sm:gap-3">
          {PROJECT_WORKFLOW_STEPS.map((label, index) => {
            const step = index + 1
            const complete = step < activeStep || (step === 6 && costApprovalComplete)
            const active = step === activeStep && !complete
            const href = step === activeStep ? null : stepHrefs[index]
            const content = (
              <>
                <span
                  className={cn(
                    'flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums',
                    complete && 'border-emerald-800 bg-emerald-800 text-white',
                    active && 'border-emerald-700 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-700/15',
                    !complete && !active && 'border-slate-200 bg-white/70 text-slate-500',
                  )}
                >
                  {complete ? <Check className="size-3.5" aria-hidden="true" /> : step}
                </span>
                <span className={cn('truncate text-xs font-semibold', active ? 'text-emerald-950' : complete ? 'text-emerald-800' : 'text-slate-500')}>
                  {label}
                </span>
              </>
            )
            return (
              <li key={label} aria-current={active ? 'step' : undefined} className="flex min-w-0 flex-1 items-center gap-2">
                {href ? (
                  <Link
                    href={href}
                    aria-label={`Go to ${label}`}
                    className="flex min-w-0 items-center gap-2 rounded-md hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                  >
                    {content}
                  </Link>
                ) : (
                  <span className="flex min-w-0 items-center gap-2">{content}</span>
                )}
                {step < PROJECT_WORKFLOW_STEPS.length && (
                  <span aria-hidden="true" className={cn('h-px min-w-3 flex-1', complete ? 'bg-emerald-400' : 'bg-slate-200')} />
                )}
              </li>
            )
          })}
        </ol>

        {/* Show Find Freelancer button when on Feasibility step */}
        {activeStep === 4 && onFindFreelancer && (
          <button
            type="button"
            onClick={onFindFreelancer}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[9px] bg-[#075B46] px-3.5 text-xs font-semibold leading-none whitespace-nowrap text-white shadow-xs transition hover:bg-[#094e3a]"
          >
            Next: Find a freelancer <ArrowRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  )
}
