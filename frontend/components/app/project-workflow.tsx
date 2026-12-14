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
    <nav aria-label="Project setup progress" className="glass-panel min-w-0 rounded-xl border p-2.5 sm:p-3">
      <div className="flex min-w-0 flex-col gap-3 2xl:flex-row 2xl:items-center">
        <ol className="grid min-w-0 flex-1 grid-cols-2 gap-1.5 sm:grid-cols-3 xl:flex xl:items-center xl:gap-3">
          {PROJECT_WORKFLOW_STEPS.map((label, index) => {
            const step = index + 1
            const complete = step < activeStep || (step === 6 && costApprovalComplete)
            const active = step === activeStep && !complete
            return (
              <li key={label} aria-current={active ? 'step' : undefined} className={cn(
                'flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1.5 xl:p-0',
                active && 'bg-emerald-50 xl:bg-transparent',
              )}>
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums sm:size-7',
                    complete && 'border-emerald-800 bg-emerald-800 text-white',
                    active && 'border-emerald-700 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-700/15',
                    !complete && !active && 'border-slate-200 bg-white/70 text-slate-500',
                  )}
                >
                  {complete ? <><Check className="size-3.5" aria-hidden="true" /><span className="sr-only">Completed</span></> : step}
                </span>
                <span className={cn('text-xs leading-tight font-semibold', active ? 'text-emerald-950' : complete ? 'text-emerald-800' : 'text-slate-500')}>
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
                  <span aria-hidden="true" className={cn('hidden h-px min-w-2 flex-1 xl:block', complete ? 'bg-emerald-400' : 'bg-slate-200')} />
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
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[9px] bg-[#075B46] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#094e3a] sm:self-end 2xl:min-h-9 2xl:self-auto"
          >
            Next: Find a freelancer <ArrowRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  )
}
