import type { Brief, Profile } from './types'

export const DEFAULT_PROFILE: Profile = { name: 'BriefReady User', role: 'CLIENT' }

export const SAMPLE_REQUESTS = [
  {
    title: 'Clinic Demo Scenario (sample)',
    text: 'I want to build a website for a small clinic where patients can view available doctors, check consultation timings, and request appointments. The clinic should be able to manage appointment requests. I want it to be affordable and completed quickly.',
  },
  {
    title: 'E-Commerce Storefront',
    text: 'I want to build an e-commerce website where users can browse products, add them to a cart, and pay online with a card. Customers should be able to create an account. The design should look modern.',
  },
  {
    title: 'SaaS Booking Portal',
    text: 'Need a modern appointment booking web app for my clinic. Patients should pick a doctor and an available time slot, get email reminders, and the admin should manage schedules. Launch in 8 weeks.',
  },
  {
    title: 'Portfolio & Agency Site',
    text: 'Build a clean website for our architecture studio with project case studies, a gallery for each project, a blog, and a contact form for new enquiries. It must be responsive on mobile.',
  },
]

export const SEED_BRIEFS: Brief[] = [
  {
    id: 'BR-001',
    title: 'E-commerce Website',
    description:
      'I want to build an e-commerce website where users can browse products, add them to a cart, and pay online. The design should look modern.',
    summary:
      'E-commerce Website with 2 confirmed requirements traced to the request. 2 open questions must be answered before kickoff.',
    createdBy: 'CLIENT',
    createdAt: '2026-12-03T10:24:00.000Z',
    status: 'draft',
    requirements: [
      { id: 'r1-1', text: 'Product catalog with browsable listings', category: 'Commerce', status: 'confirmed', evidence: 'users can browse products' },
      { id: 'r1-2', text: 'Shopping cart and online payments', category: 'Commerce', status: 'confirmed', evidence: 'add them to a cart, and pay online' },
      { id: 'r1-3', text: 'Quality expectation "modern" needs a measurable definition', category: 'Experience', status: 'unclear', evidence: 'The design should look modern' },
      { id: 'r1-4', text: 'User accounts and order history are not specified', category: 'Accounts', status: 'missing' },
    ],
    clarifications: [
      { id: 'c1-1', requirementId: 'r1-3', question: 'What does "modern" mean for this project? Share two or three reference sites you like.' },
      { id: 'c1-2', requirementId: 'r1-4', question: 'Should customers create accounts to view order history, or check out as guests?' },
    ],
    deliverables: [
      { id: 'd1-1', label: 'Product catalog & listing pages', done: true },
      { id: 'd1-2', label: 'Cart experience', done: true },
      { id: 'd1-3', label: 'Checkout & payment flow', done: false },
    ],
  },
  {
    id: 'BR-002',
    title: 'B2B Client Onboarding Portal',
    description:
      'We need a B2B client onboarding portal where new clients upload compliance documents, track their onboarding progress, and receive email notifications at each step.',
    summary: 'B2B Client Onboarding Portal with 3 confirmed requirements. All clarifications answered and approved.',
    createdBy: 'CLIENT',
    createdAt: '2026-11-29T15:02:00.000Z',
    status: 'approved',
    requirements: [
      { id: 'r2-1', text: 'Secure compliance document uploads', category: 'Data', status: 'confirmed', evidence: 'new clients upload compliance documents' },
      { id: 'r2-2', text: 'Onboarding progress tracking', category: 'Accounts', status: 'confirmed', evidence: 'track their onboarding progress' },
      { id: 'r2-3', text: 'Email notifications for each onboarding step', category: 'Messaging', status: 'confirmed', evidence: 'receive email notifications at each step' },
    ],
    clarifications: [
      { id: 'c2-1', question: 'Which file types and size limits should uploads accept?', answer: 'PDF and PNG up to 20 MB each.' },
    ],
    deliverables: [
      { id: 'd2-1', label: 'Document upload pipeline', done: true },
      { id: 'd2-2', label: 'Onboarding progress tracker', done: false },
      { id: 'd2-3', label: 'Notification system', done: false },
    ],
  },
  {
    id: 'BR-003',
    title: 'Support Operations Analytics Dashboard',
    description:
      'Create a lightweight internal analytics dashboard for our support team that shows ticket volume, response times, and agent workload with filters by week.',
    summary: 'Support Operations Analytics Dashboard with 2 confirmed requirements. 1 open question remains.',
    createdBy: 'FREELANCER',
    createdAt: '2026-11-24T09:40:00.000Z',
    status: 'draft',
    requirements: [
      { id: 'r3-1', text: 'Analytics dashboard with ticket volume and response times', category: 'Insights', status: 'confirmed', evidence: 'shows ticket volume, response times, and agent workload' },
      { id: 'r3-2', text: 'Weekly filtering', category: 'Discovery', status: 'confirmed', evidence: 'with filters by week' },
      { id: 'r3-3', text: 'Quality expectation "lightweight" needs a measurable definition', category: 'Experience', status: 'unclear', evidence: 'Create a lightweight internal analytics dashboard' },
    ],
    clarifications: [
      { id: 'c3-1', requirementId: 'r3-3', question: 'Which views and metrics are essential for the lightweight first release?' },
    ],
    deliverables: [
      { id: 'd3-1', label: 'Analytics dashboard', done: false },
      { id: 'd3-2', label: 'Search & filter controls', done: false },
    ],
  },
]
