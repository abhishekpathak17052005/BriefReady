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
            const href = step === activeStep ? null : stepHrefs[index]
            const content = (
              <>
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums sm:size-7',
                    complete && 'border-success bg-success-soft text-success',
                    active && 'border-primary bg-accent text-accent-foreground ring-2 ring-ring/15',
                    !complete && !active && 'border-border bg-card/70 text-muted-foreground',
                  )}
                >
                  {complete ? <><Check className="size-3.5" aria-hidden="true" /><span className="sr-only">Completed</span></> : step}
                </span>
                <span className={cn('text-xs leading-tight font-semibold', active ? 'text-accent-foreground' : complete ? 'text-success' : 'text-muted-foreground')}>
                  {label}
                </span>
              </>
            )
            return (
              <li key={label} aria-current={active ? 'step' : undefined} className={cn(
                'flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1.5 xl:p-0',
                active && 'bg-accent xl:bg-transparent',
              )}>
                {href ? (
                  <Link
                    href={href}
                    className="flex min-w-0 items-center gap-2 rounded-md hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {content}
                  </Link>
                ) : (
                  <span className="flex min-w-0 items-center gap-2">{content}</span>
                )}
                {step < PROJECT_WORKFLOW_STEPS.length && (
                  <span aria-hidden="true" className={cn('hidden h-px min-w-2 flex-1 xl:block', complete ? 'bg-success-soft' : 'bg-muted')} />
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
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[9px] bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs transition hover:bg-primary-hover sm:self-end 2xl:min-h-9 2xl:self-auto"
          >
            Next: Find a freelancer <ArrowRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  )
}
