import { Hero, LandingNav } from '@/components/landing/hero'
import { ProofSection } from '@/components/landing/proof-section'
import { CtaFooter, Faq, Features, Pricing, Process } from '@/components/landing/sections'

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <LandingNav />
      <main>
        <Hero />
        <Features />
        <Process />
        <ProofSection />
        <Pricing />
        <Faq />
      </main>
      <CtaFooter />
    </div>
  )
}
