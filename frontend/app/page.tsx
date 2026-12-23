import { lazy, Suspense } from 'react'
import { Hero, LandingNav } from '@/components/landing/hero'
import { ProofSection } from '@/components/landing/proof-section'
import { CtaFooter, Faq, Features } from '@/components/landing/sections'
import type { ProcessRailStep } from '@/components/annnimate/process-rail/process-rail'
import { FileText } from 'lucide-react'

const ElasticDivider = lazy(() => import('@/components/annnimate/elastic-divider/elastic-divider'))
const TextReveal = lazy(() => import('@/components/annnimate/text-reveal/text-reveal'))
const ProcessRail = lazy(() => import('@/components/annnimate/process-rail/process-rail'))
const FeatureDialog = lazy(() => import('@/components/annnimate/feature-dialog/feature-dialog'))
const FeaturePreviews = lazy(() =>
  import('@/components/landing/feature-previews').then((m) => ({ default: m.FeaturePreviews })),
)

const PROCESS_STEPS: readonly ProcessRailStep[] = [
  {
    num: '01',
    title: 'Scope',
    text: 'Unclear wording like “modern” turns into a confirmed layout and payment requirement.',
    image: '/images/illustrations/stage-scope.svg',
    alt: 'Illustration of scoping requirements into a structured brief',
  },
  {
    num: '02',
    title: 'Match',
    text: 'A matching freelancer profile appears alongside the approved brief.',
    image: '/images/illustrations/stage-match.svg',
    alt: 'Illustration of matching a client brief with a freelancer',
  },
  {
    num: '03',
    title: 'Propose',
    text: 'Example budget and timeline move between offer and counter-offer until both sides align.',
    image: '/images/illustrations/stage-propose.svg',
    alt: 'Illustration of a work proposal and negotiation',
  },
  {
    num: '04',
    title: 'Sign',
    text: 'Both parties sign the same agreement version before work begins.',
    image: '/images/illustrations/stage-sign.svg',
    alt: 'Illustration of signing the project services agreement',
  },
  {
    num: '05',
    title: 'Deliver',
    text: 'Work is submitted and approved phase by phase. Live milestone payments are still in progress.',
    image: '/images/illustrations/stage-deliver.svg',
    alt: 'Illustration of phase-by-phase project delivery tracking',
  },
]

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <LandingNav />
      <main>
        <Hero />

        {/* Single text-reveal statement + sample brief preview below the hero */}
        <section className="mx-auto max-w-5xl px-5 py-12 text-center md:px-8 md:py-16">
          <Suspense
            fallback={
              <p className="text-2xl font-semibold text-foreground sm:text-3xl md:text-4xl">
                Two perspectives, one shared intention.
              </p>
            }
          >
            <TextReveal type="words" duration={0.65} stagger={0.05} start="top 90%">
              <p className="text-2xl font-semibold text-foreground sm:text-3xl md:text-4xl">
                Two perspectives, one shared intention.
              </p>
            </TextReveal>
          </Suspense>

          <div className="mx-auto mt-8 max-w-md text-left">
            <Suspense fallback={null}>
              <FeatureDialog
                label="Sample brief"
                title="See a sample brief"
                summary="Inspect an illustrative online-store brief showing how Confirmed, Unclear, and Missing requirements stay separated."
                icon={FileText}
                details={[
                  'Confirmed: “People pay online with a card.”',
                  'Unclear: “Make it look modern” — opened as a layout & reference-site question.',
                  'Missing: Delivery regions, tax invoicing, and post-launch support ownership.',
                ]}
                note="This is a sample brief for illustration only—not live customer data or an automatically approved contract."
              />
            </Suspense>
          </div>
        </section>

        <Suspense fallback={<div className="mx-auto h-px max-w-6xl bg-border" aria-hidden="true" />}>
          <ElasticDivider color="var(--border)" />
        </Suspense>

        <Features />

        <Suspense fallback={null}>
          <FeaturePreviews />
        </Suspense>

        <Suspense
          fallback={
            <section id="process" className="bg-card py-16">
              <div className="mx-auto max-w-7xl px-5 md:px-8">
                <h2 className="text-3xl font-semibold">How it works</h2>
              </div>
            </section>
          }
        >
          <ProcessRail steps={PROCESS_STEPS} />
        </Suspense>

        <Suspense fallback={<div className="mx-auto h-px max-w-6xl bg-border" aria-hidden="true" />}>
          <ElasticDivider color="var(--border)" />
        </Suspense>

        <ProofSection />
        <Faq />
      </main>
      <CtaFooter />
    </div>
  )
}
