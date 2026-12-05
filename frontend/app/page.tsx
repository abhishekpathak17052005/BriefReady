import { Hero, LandingNav } from '@/components/landing/hero'
import { CtaFooter, Faq, Features, Pricing, Process, ResultsBand, Testimonial } from '@/components/landing/sections'

export default function Home() {
  return (
    <>
      <LandingNav />
      <main>
        <Hero />
        <Features />
        <ResultsBand />
        <Process />
        <Testimonial />
        <Pricing />
        <Faq />
      </main>
      <CtaFooter />
    </>
  )
}
