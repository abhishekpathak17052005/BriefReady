import type { Brief, Clarification, Deliverable, Requirement, Role } from './types'

interface FeatureRule {
  pattern: RegExp
  text: string
  category: string
  deliverable: string
}

const FEATURE_RULES: FeatureRule[] = [
  { pattern: /\bbrows\w*|catalog|product (list|page)s?/i, text: 'Product catalog with browsable listings', category: 'Commerce', deliverable: 'Product catalog & listing pages' },
  { pattern: /\bcart\b|basket/i, text: 'Shopping cart to collect items before purchase', category: 'Commerce', deliverable: 'Cart experience' },
  { pattern: /checkout|pay(ment|ments)?\b|stripe|purchase/i, text: 'Checkout and online payments', category: 'Commerce', deliverable: 'Checkout & payment flow' },
  { pattern: /log ?in|sign ?up|account|register|auth/i, text: 'User accounts with sign-in', category: 'Accounts', deliverable: 'Authentication & account pages' },
  { pattern: /admin|back ?office|manage (products|orders|users)/i, text: 'Admin area for managing content and records', category: 'Operations', deliverable: 'Admin management console' },
  { pattern: /book(ing)?|appointment|schedul|calendar|slot/i, text: 'Appointment booking with available time slots', category: 'Scheduling', deliverable: 'Booking calendar & flow' },
  { pattern: /upload|document|file|compliance/i, text: 'Secure document uploads', category: 'Data', deliverable: 'Document upload pipeline' },
  { pattern: /dashboard|analytics|report|metric|chart|kpi/i, text: 'Analytics dashboard with reporting views', category: 'Insights', deliverable: 'Analytics dashboard' },
  { pattern: /search|filter/i, text: 'Search and filtering', category: 'Discovery', deliverable: 'Search & filter controls' },
  { pattern: /notif|email|remind|sms/i, text: 'Email or in-app notifications', category: 'Messaging', deliverable: 'Notification system' },
  { pattern: /portfolio|case stud|gallery|showcase/i, text: 'Portfolio of projects and case studies', category: 'Content', deliverable: 'Portfolio & case study pages' },
  { pattern: /\bblog|article|news/i, text: 'Blog or news publishing', category: 'Content', deliverable: 'Blog publishing' },
  { pattern: /contact|enquir|inquir|lead form/i, text: 'Contact or enquiry form', category: 'Content', deliverable: 'Contact form' },
  { pattern: /onboard/i, text: 'Guided client onboarding flow', category: 'Accounts', deliverable: 'Onboarding wizard' },
  { pattern: /ticket|support team|helpdesk/i, text: 'Support ticket data ingestion', category: 'Data', deliverable: 'Ticket data connectors' },
  { pattern: /order|track/i, text: 'Order history and tracking', category: 'Commerce', deliverable: 'Order history pages' },
  { pattern: /review|rating/i, text: 'Customer reviews and ratings', category: 'Commerce', deliverable: 'Reviews module' },
]

const VAGUE_TERMS = /\b(modern|clean|nice|simple|easy|fast|user[- ]friendly|beautiful|lightweight|some|maybe|probably|etc|scalable|intuitive|professional|good|best|sleek)\b/i

interface GapRule {
  test: RegExp
  text: string
  category: string
  question: string
}

const GAP_RULES: GapRule[] = [
  { test: /budget|\$|usd|eur|₹|cost|price range/i, text: 'Budget range is not specified', category: 'Commercial', question: 'What budget range should this project be scoped against?' },
  { test: /deadline|timeline|launch|weeks?|months?|by (q[1-4]|january|february|march|april|may|june|july|august|september|october|november|december)/i, text: 'Timeline or launch date is not specified', category: 'Commercial', question: 'Is there a target launch date or hard deadline?' },
  { test: /mobile|ios|android|responsive|desktop|tablet/i, text: 'Target devices and platforms are not specified', category: 'Platform', question: 'Which devices must be supported at launch (desktop, mobile web, native apps)?' },
  { test: /host|deploy|vercel|aws|server|cloud/i, text: 'Hosting and deployment ownership is not specified', category: 'Platform', question: 'Who will own hosting, domains, and deployment after handover?' },
  { test: /content|copy|images|photos|write/i, text: 'Content and copy ownership is not specified', category: 'Content', question: 'Who will provide final copy, images, and product data?' },
]

const VAGUE_QUESTIONS: Record<string, string> = {
  modern: 'What does "modern" mean for this project? Share two or three reference sites you like.',
  clean: 'What does a "clean" design look like to you? Any reference sites?',
  simple: 'Which features must be in the simplest first version, and which can wait?',
  easy: 'Who are the primary users, and what should be easy for them specifically?',
  fast: 'What response or load time would you consider "fast" enough?',
  lightweight: 'Which views and metrics are essential for the lightweight first release?',
  some: 'Can you list exactly which items you mean by "some"?',
  maybe: 'Is this item in scope for launch, or a future nice-to-have?',
  scalable: 'What user or traffic volume do you expect in the first year?',
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 3)
}

function findClause(sentence: string, pattern: RegExp): string {
  const clauses = sentence.split(/,|\band\b|\bwhere\b|\bwith\b/i).map((c) => c.trim())
  const hit = clauses.find((c) => pattern.test(c) && c.split(' ').length >= 2)
  return (hit ?? sentence).replace(/[.!?;]+$/, '')
}

function inferTitle(text: string): string {
  const lower = text.toLowerCase()
  if (/e-?commerce|online store|storefront|shop/.test(lower)) return 'E-commerce Website'
  if (/book|appointment|clinic/.test(lower)) return 'Booking Portal'
  if (/onboard/.test(lower)) return 'Client Onboarding Portal'
  if (/dashboard|analytics/.test(lower)) return 'Analytics Dashboard'
  if (/portfolio|agency|studio/.test(lower)) return 'Portfolio & Agency Site'
  if (/blog/.test(lower)) return 'Content & Blog Site'
  const words = text.replace(/^(i|we) (want|need|would like) (to build |a |an )?/i, '').split(' ').slice(0, 5).join(' ')
  return words.charAt(0).toUpperCase() + words.slice(1).replace(/[.,]$/, '')
}

let counter = 0
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`

export interface AnalysisResult {
  title: string
  summary: string
  requirements: Requirement[]
  clarifications: Clarification[]
  deliverables: Deliverable[]
}

export function analyzeRequest(description: string): AnalysisResult {
  const sentences = splitSentences(description)
  const requirements: Requirement[] = []
  const clarifications: Clarification[] = []
  const deliverables: Deliverable[] = []
  const seen = new Set<string>()

  for (const sentence of sentences) {
    for (const rule of FEATURE_RULES) {
      if (rule.pattern.test(sentence) && !seen.has(rule.text)) {
        seen.add(rule.text)
        requirements.push({
          id: uid('req'),
          text: rule.text,
          category: rule.category,
          status: 'confirmed',
          evidence: findClause(sentence, rule.pattern),
        })
        deliverables.push({ id: uid('del'), label: rule.deliverable, done: false })
      }
    }

    const vague = sentence.match(VAGUE_TERMS)
    if (vague) {
      const term = vague[1].toLowerCase()
      const reqId = uid('req')
      requirements.push({
        id: reqId,
        text: `Quality expectation "${term}" needs a measurable definition`,
        category: 'Experience',
        status: 'unclear',
        evidence: sentence.replace(/[.!?;]+$/, ''),
      })
      clarifications.push({
        id: uid('clr'),
        requirementId: reqId,
        question: VAGUE_QUESTIONS[term] ?? `What exactly do you mean by "${term}" here?`,
      })
    }
  }

  const gaps = GAP_RULES.filter((gap) => !gap.test.test(description)).slice(0, 3)
  for (const gap of gaps) {
    const reqId = uid('req')
    requirements.push({ id: reqId, text: gap.text, category: gap.category, status: 'missing' })
    clarifications.push({ id: uid('clr'), requirementId: reqId, question: gap.question })
  }

  const confirmed = requirements.filter((r) => r.status === 'confirmed').length
  const title = inferTitle(description)
  const summary =
    confirmed > 0
      ? `${title} with ${confirmed} confirmed requirement${confirmed === 1 ? '' : 's'} traced to the request. ${clarifications.length} open question${clarifications.length === 1 ? '' : 's'} must be answered before kickoff.`
      : `The request does not yet describe concrete features. ${clarifications.length} questions will help define scope.`

  return { title, summary, requirements, clarifications, deliverables }
}

export function createBrief(description: string, createdBy: Role, existingCount: number): Brief {
  const result = analyzeRequest(description)
  return {
    id: `BR-${String(existingCount + 1).padStart(3, '0')}`,
    description: description.trim(),
    createdBy,
    createdAt: new Date().toISOString(),
    status: 'draft',
    ...result,
  }
}

export function clarityScore(brief: Pick<Brief, 'requirements' | 'clarifications'>): number {
  const total = brief.requirements.length
  if (total === 0) return 0
  const confirmed = brief.requirements.filter((r) => r.status === 'confirmed').length
  const answered = brief.clarifications.filter((c) => c.answer?.trim()).length
  const resolvedRatio = brief.clarifications.length ? answered / brief.clarifications.length : 1
  return Math.round(((confirmed / total) * 0.6 + resolvedRatio * 0.4) * 100)
}
