import Image from '@/components/ui/image'
import { Link } from '@/components/navigation/link'
import { ArrowRight, CheckCircle2, Play, Quote, TrendingUp } from 'lucide-react'
import { Logo } from '@/components/brand/logo'

const NAV = [
  { href: '#features', label: 'Features' },
  { href: '#process', label: 'How it works' },
  { href: '#results', label: 'Results' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#faq', label: 'FAQ' },
]

export function LandingNav() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-card/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-5 md:px-8">
        <Link href="/" aria-label="BriefReady home">
          <Logo subtitle={false} />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-8 text-sm font-medium text-foreground/80 lg:flex">
          {NAV.map((n) => (
            <a key={n.href} href={n.href} className="hover:text-primary">{n.label}</a>
          ))}
        </nav>
        <div className="flex items-center gap-3">
          <Link href="/dashboard" className="hidden text-sm font-semibold text-foreground/80 hover:text-primary sm:block">
            Sign in
          </Link>
          <Link href="/dashboard/new" className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">
            Start a brief <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  )
}

export function Hero() {
  return (
    <section className="relative overflow-hidden bg-card">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 pt-14 pb-20 md:px-8 lg:grid-cols-2 lg:pt-20">
        <div className="flex flex-col gap-6">
          <span className="animate-rise w-fit rounded-full border border-brand/30 bg-secondary px-3 py-1 text-xs font-semibold tracking-wider text-primary uppercase">
            AI scoping for clients &amp; freelancers
          </span>
          <h1 className="animate-rise text-5xl leading-[1.05] font-bold tracking-tight text-balance [animation-delay:60ms] md:text-6xl">
            Turn vague ideas into briefs <span className="text-brand">you can build.</span>
          </h1>
          <p className="animate-rise max-w-lg text-lg leading-relaxed text-muted-foreground text-pretty [animation-delay:120ms]">
            BriefReady reads a client&apos;s request, separates what&apos;s confirmed from what&apos;s unclear or missing, and backs every requirement with the exact quote it came from.
          </p>
          <div className="animate-rise flex flex-wrap items-center gap-3 [animation-delay:180ms]">
            <Link href="/dashboard/new" className="inline-flex items-center gap-2 rounded-full bg-primary px-6 py-3.5 text-base font-semibold text-primary-foreground hover:opacity-90">
              Generate a free brief <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-full border bg-card px-6 py-3.5 text-base font-semibold hover:bg-muted">
              <Play className="size-4 fill-current text-brand" aria-hidden="true" /> Explore the workspace
            </Link>
          </div>
          <ul className="animate-rise flex flex-wrap gap-x-6 gap-y-2 text-sm text-foreground/80 [animation-delay:240ms]">
            {['No sign-up for the demo', 'Exact source quotes', 'Copy-ready output'].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <CheckCircle2 className="size-4 text-brand" aria-hidden="true" /> {t}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          <div className="absolute inset-x-8 bottom-0 top-12 rounded-[2.5rem] bg-secondary" aria-hidden="true" />
          <Image
            src="/images/hero-brief.png"
            alt="3D clipboard holding a project brief with green checkmarks and a magnifying glass"
            width={1408}
            height={768}
            priority
            className="animate-float relative w-full rounded-3xl"
          />
          <div className="absolute top-6 left-0 rounded-2xl border bg-card p-4 shadow-lg md:left-2">
            <p className="text-2xl font-bold">+64%</p>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <TrendingUp className="size-3.5 text-brand" aria-hidden="true" /> Scope clarity
            </p>
          </div>
          <div className="absolute right-0 bottom-10 max-w-56 rounded-2xl border bg-card p-4 shadow-lg md:right-2">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
              <Quote className="size-3.5" aria-hidden="true" /> Evidence
            </p>
            <p className="mt-1 text-sm leading-snug">&ldquo;pay online with a card&rdquo;</p>
            <p className="mt-2 inline-block rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold text-primary">Confirmed</p>
          </div>
          <div className="absolute -top-4 right-6 hidden rounded-2xl border bg-card p-4 shadow-lg md:block">
            <p className="text-2xl font-bold">3</p>
            <p className="text-xs text-muted-foreground">Questions found</p>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-5 pb-16 md:px-8">
        <div className="flex flex-col items-center gap-6 rounded-2xl border bg-card px-6 py-6 shadow-sm md:flex-row md:justify-between">
          <p className="text-sm font-semibold text-muted-foreground">Built for teams that scope work</p>
          <ul className="flex flex-wrap justify-center gap-x-10 gap-y-3 text-lg font-bold text-foreground/60">
            {['Freelancers', 'Design studios', 'Dev agencies', 'Product teams', 'Consultants'].map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
