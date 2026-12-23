export interface Testimonial {
  name: string
  role: 'Client' | 'Freelancer'
  quote: string
  avatarUrl?: string
  consent: true
}

/**
 * Only add verified testimonials with explicit consent.
 * While empty, the landing page shows the labeled "Example scenarios" section instead.
 */
export const TESTIMONIALS: readonly Testimonial[] = []
