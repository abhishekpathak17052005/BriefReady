'use client'

import {
  LegalContactSection,
  LegalPageHeader,
  LegalPageLayout,
  LegalSection,
} from '@/components/legal/legal-page'
import {
  TERMS_CONTACT,
  TERMS_INTRO,
  TERMS_METADATA,
  TERMS_SECTIONS,
} from '@/lib/legal/terms-of-use-content'

export default function TermsOfUsePage() {
  const tocItems = TERMS_SECTIONS.map((s) => ({
    id: s.id,
    number: s.number,
    title: s.title,
  }))

  return (
    <LegalPageLayout
      title={TERMS_METADATA.title}
      description={TERMS_METADATA.description}
      tocItems={tocItems}
      header={
        <LegalPageHeader
          eyebrow={TERMS_METADATA.eyebrow}
          title={TERMS_METADATA.heading}
          subtitle={TERMS_METADATA.subtitle}
          meta={[{ label: 'Last updated', value: TERMS_METADATA.lastUpdated }]}
          introParagraphs={TERMS_INTRO.paragraphs}
        />
      }
    >
      {TERMS_SECTIONS.map((section) => (
        <LegalSection
          key={section.id}
          id={section.id}
          number={section.number}
          title={section.title}
          intro={section.intro}
          paragraphs={section.paragraphs}
          bullets={section.bullets}
          subsections={section.subsections}
          callout={section.callout}
          highlighted={section.highlighted}
        >
          {section.id === 'contact-and-grievances' && (
            <LegalContactSection
              fields={[
                { label: 'Legal entity', value: TERMS_CONTACT.legalEntity },
                { label: 'Registered address', value: TERMS_CONTACT.registeredAddress },
                { label: 'Support', value: TERMS_CONTACT.supportEmail },
                { label: 'Legal enquiries', value: TERMS_CONTACT.legalEmail },
                { label: 'Privacy enquiries', value: TERMS_CONTACT.privacyEmail },
                { label: 'Grievance officer', value: TERMS_CONTACT.grievanceOfficer },
                { label: 'Grievance email', value: TERMS_CONTACT.grievanceEmail },
                { label: 'Website', value: TERMS_CONTACT.websiteUrl },
              ]}
              tagline="BriefReady — Clearer requirements. Better project agreements."
              links={[
                { label: 'Privacy & AI', href: '/privacy-ai' },
                { label: 'Back to BriefReady home', href: '/' },
                { label: 'Help & Support', href: '/dashboard/help' },
              ]}
            />
          )}
        </LegalSection>
      ))}
    </LegalPageLayout>
  )
}
