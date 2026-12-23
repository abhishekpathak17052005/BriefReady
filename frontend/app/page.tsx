import { Hero, LandingNav } from '@/components/landing/hero'
import { HowItWorksStory } from '@/components/landing/how-it-works-story'
import { ProofSection } from '@/components/landing/proof-section'
import { CtaFooter, Faq, Features } from '@/components/landing/sections'

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background">
      <LandingNav />
      <main>
        <Hero />
        <Features />
        <HowItWorksStory />
        <ProofSection />
        <Faq />
      </main>
      <CtaFooter />
    </div>
  )
}
