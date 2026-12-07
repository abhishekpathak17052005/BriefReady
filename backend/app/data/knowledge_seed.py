from app.schemas.knowledge_schema import IngestionDocumentResult, KnowledgeDocumentInput
from app.services.knowledge_ingestion_service import ingest_knowledge_documents

INITIAL_KNOWLEDGE_DOCUMENTS: list[KnowledgeDocumentInput] = [
    KnowledgeDocumentInput(
        doc_id="kb-clinic-appointments",
        title="Clinic Appointment Booking Systems — Scoping & Workflow Reference",
        source="BriefReady Internal Template: Clinic Appointments v1",
        source_type="internal_template",
        category="clinic_appointments",
        version=1,
        approval_status="approved",
        tags=["clinic", "healthcare", "appointments", "booking", "reminders"],
        content="""
BriefReady Internal Template: Clinic Appointment Systems.

Typical core workflows include a public clinic and doctor directory, consultation timing and specialty visibility, patient appointment booking or request submission, and clinic staff schedule management.

Key scoping clarifications to confirm before committing build effort:
1. Appointment confirmation mode: does the client want a simple appointment request form confirmed manually by staff, or real-time calendar slot locking with double-booking prevention?
2. Doctor availability rules: fixed weekly consultation hours vs per-doctor leaves, holiday overrides, and buffer time between consultations.
3. Patient notifications: email reminders, SMS alerts, or WhatsApp updates, and who owns the third-party messaging account and recurring cost.
4. Patient accounts vs guest booking: whether patients must sign in to reschedule/cancel or submit requests without registration.
5. Consultation fees and payments: display consultation fee information only vs online prepayment/deposits via a payment gateway.
6. Patient privacy and compliance: whether storing medical notes, prescriptions, or health history triggers stricter regional privacy controls and access logging.

Technical & feasibility notes:
- Starting with an appointment-request workflow avoids complex real-time slot synchronization and external EHR integrations in v1.
- Automated reminders depend on an external email or SMS delivery provider and sender domain setup.
""",
    ),
    KnowledgeDocumentInput(
        doc_id="kb-ecommerce",
        title="E-Commerce Storefront — Scoping, Payments & Fulfillment Reference",
        source="BriefReady Internal Template: E-Commerce Websites v1",
        source_type="internal_template",
        category="ecommerce",
        version=1,
        approval_status="approved",
        tags=["ecommerce", "storefront", "catalog", "cart", "checkout", "payments"],
        content="""
BriefReady Internal Template: E-Commerce Websites.

Typical storefront building blocks include product catalog browsing and category filtering, product detail pages (pricing, variants, stock visibility), shopping cart state, checkout, order confirmation, and product/order administration.

Key scoping clarifications to confirm before committing build effort:
1. Payment provider and supported methods: card payments, UPI/local wallets, cash on delivery, currency, and whether test/live merchant credentials exist.
2. Guest checkout vs mandatory customer accounts: whether shoppers need login for order tracking, saved addresses, and wishlists.
3. Product catalog complexity: simple items vs size/color variants, inventory stock decrements, bulk CSV import, and digital vs physical goods.
4. Shipping and tax rules: flat-rate shipping, region-based rates, courier tracking integration, and GST/VAT tax calculation.
5. Returns, cancellations, and refunds: automated refund triggers vs manual admin handling.

Technical & feasibility notes:
- Online card payments require PCI-compliant hosted checkout or tokenization via an external payment gateway rather than storing raw card numbers.
- Real-time inventory reservation and multi-warehouse shipping rate integrations significantly increase backend complexity compared to flat-rate fulfillment.
""",
    ),
    KnowledgeDocumentInput(
        doc_id="kb-portfolio-business",
        title="Portfolio & Business Websites — Content Ownership & Scope Reference",
        source="BriefReady Internal Template: Portfolio & Business Sites v1",
        source_type="internal_template",
        category="portfolio_business",
        version=1,
        approval_status="approved",
        tags=["portfolio", "agency", "studio", "cms", "blog", "contact"],
        content="""
BriefReady Internal Template: Portfolio and Business Websites.

Core sections typically cover service overview pages, case study or project showcase galleries, blog or insights publishing, responsive mobile layouts, and lead-capture contact or enquiry forms.

Key scoping clarifications to confirm before committing build effort:
1. Content management ownership: will the client edit case studies and blog posts through a CMS/admin interface, or keep content developer-managed?
2. Content and media readiness: who supplies project copy, photography, branding assets, and legal pages (privacy policy, terms)?
3. Lead routing and spam protection: where enquiry form submissions should go (email forwarding, CRM webhook, or stored inbox) and anti-spam verification needs.
4. SEO and performance expectations: metadata control, sitemap, analytics tracking, and image optimization for media-heavy galleries.

Technical & feasibility notes:
- A static or headless-CMS-backed business website is lower complexity and lower operational risk than building a bespoke custom CMS from scratch.
- Timeline slips on portfolio and agency websites are most commonly caused by late client copy, photography, or design revision cycles.
""",
    ),
    KnowledgeDocumentInput(
        doc_id="kb-auth-authorization",
        title="Authentication & Authorization — Security & Role Architecture Reference",
        source="BriefReady Technical Reference: Auth & Access Control v1",
        source_type="technical_reference",
        category="auth_authorization",
        version=1,
        approval_status="approved",
        tags=["authentication", "authorization", "rbac", "oauth", "security", "sessions"],
        content="""
BriefReady Technical Reference: Authentication and Authorization.

Common authentication patterns include email/password sign-in with hashed credentials, passwordless magic links/OTP, and federated OAuth/SSO providers (such as Google or enterprise identity providers).

Critical scoping and security decisions:
1. User roles and permissions (RBAC): clearly list distinct roles (e.g., Admin, Staff/Doctor, Customer/Patient) and which records each role can view, edit, or delete.
2. Account recovery and verification: email verification, password reset links, and multi-factor authentication requirements.
3. Session lifecycle: short-lived access tokens vs server sessions, revocation on sign-out, and admin account suspension.
4. Tenant or data isolation: ensure users can only access their own orders, bookings, or records unless granted explicit administrative scope.

Technical & feasibility notes:
- Multi-role portals with fine-grained permissions, audit logs, and enterprise SSO/SAML require substantially more testing and access-control enforcement than single-role customer accounts.
- Using managed authentication or proven password-hashing standards avoids common credential-storage security vulnerabilities.
""",
    ),
    KnowledgeDocumentInput(
        doc_id="kb-api-database",
        title="API & Database Architecture — Data Modeling & Reliability Reference",
        source="BriefReady Technical Reference: API & Database Architecture v1",
        source_type="technical_reference",
        category="api_database",
        version=1,
        approval_status="approved",
        tags=["api", "database", "validation", "concurrency", "webhooks", "integrations"],
        content="""
BriefReady Technical Reference: API and Database Architecture.

Core engineering considerations for reliable backend systems:
1. Strict schema validation at API boundaries: validate input types, required fields, length bounds, and reject unexpected fields to prevent corrupted state.
2. Data model and indexing: relational databases fit structured transactional workflows (invoices, inventory locks), while document stores suit flexible nested documents (briefs, dynamic session forms); indexes must cover primary lookup and filter keys.
3. Concurrency and idempotency: protect state updates (double booking, duplicate payments, parallel edits) with revision checks, atomic updates, or idempotency keys.
4. External API & webhook resilience: third-party payment, email, calendar, and AI services can time out or rate-limit; isolate non-critical dependencies cleanly and avoid blocking request threads on slow external calls.
5. Auditability and backups: preserve edit histories, UTC timestamps, and scheduled database backups before launch.
""",
    ),
    KnowledgeDocumentInput(
        doc_id="kb-deployment-hosting",
        title="Deployment, Hosting & Operations — Launch Readiness Reference",
        source="BriefReady Technical Reference: Deployment & Hosting v1",
        source_type="technical_reference",
        category="deployment_hosting",
        version=1,
        approval_status="approved",
        tags=["deployment", "hosting", "dns", "ssl", "monitoring", "cloud"],
        content="""
BriefReady Technical Reference: Deployment and Hosting.

Key launch and operational dependencies to clarify early:
1. Infrastructure ownership: whether the client owns hosting, domain registrar, DNS, and cloud accounts or expects the builder to provision them and transfer ownership at handover.
2. Separate environments: staging/preview environment for client UAT vs production environment with separate API keys and databases.
3. TLS/SSL, custom domains, and CORS: production HTTPS certificates, DNS propagation windows, and locked-down frontend-to-backend CORS origins.
4. Secrets and environment management: keep API keys and database URIs in environment variables outside version control.
5. Monitoring and uptime expectations: health checks, error logging without exposing secrets, and automated backups.

Technical & feasibility notes:
- Managed PaaS hosting for frontend and API services reduces DevOps complexity for small and medium first releases compared to self-managed Kubernetes clusters.
- Unclear ownership of domain, DNS, or third-party billing accounts frequently delays production go-live even after application code is complete.
""",
    ),
]


def seed_approved_knowledge(
    *,
    client=None,
    collection_name: str | None = None,
) -> list[IngestionDocumentResult]:
    """Ingest the initial curated BriefReady knowledge base safely (idempotent via hashes)."""
    return ingest_knowledge_documents(
        INITIAL_KNOWLEDGE_DOCUMENTS,
        client=client,
        collection_name=collection_name,
    )
