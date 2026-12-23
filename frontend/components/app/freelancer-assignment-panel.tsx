import { ArrowRight, Users } from 'lucide-react'
import { Link } from '@/components/navigation/link'

export function FreelancerAssignmentPanel({ sessionId }: { sessionId: string }) {
  return (
    <section
      id="freelancer-assignments"
      aria-labelledby="freelancer-assignment-heading"
      className="glass-panel flex flex-wrap items-center justify-between gap-5 rounded-2xl border p-5 md:p-6"
    >
      <div className="flex items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <Users className="size-5" aria-hidden="true" />
        </span>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-primary">Project access</p>
          <h2 id="freelancer-assignment-heading" className="mt-1 text-lg font-semibold">Find and assign freelancers</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Explore active profiles, compare expertise and portfolio experience, then choose who can review this project.
          </p>
        </div>
      </div>
      <Link
        href={`/dashboard/clarification-sessions/${encodeURIComponent(sessionId)}/assign-freelancers`}
        className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
      >
        Browse freelancers <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </section>
  )
}
