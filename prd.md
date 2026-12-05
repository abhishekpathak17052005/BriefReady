BRIEFREADY
From Project Idea to Protected Delivery
An AI-powered project scoping and evidence-backed traceability platform turning unstructured client intent into verified project briefs.
ROUND 1 SUBMISSION
Project proposal and implementation plan
Comprehensive Scoping, Architecture, and Implementation Plan for Competitive Hackathon Submission

Team: Team Kinetics
Institution: GH Raisoni College of Engineering & Management, Pune
Competition: National AI Hackathon 2026
Date: 4 December 2026

Submission note: Formatted and structured for Round 1 Evaluation. Contains technical architecture, LangGraph orchestration pipelines, empirical research synthesis, and execution roadmap.










01 / OVERVIEW
1.1 Executive Summary
BriefReady is an AI-powered project scoping and evidence-backed traceability platform designed to bridge the gap between vague client requests and actionable project execution. Digital projects often start with ambiguous intent, leaving freelancers and small teams to estimate and build against unverified assumptions. BriefReady introduces a structured 6-step MVP workflow: Project Idea Submission, Requirement Extraction, Requirement Classification, AI Clarification, Brief Generation & Review, and Human Approval & Export. By anchoring every extracted requirement to exact source quotes and maintaining explicit human authorization, BriefReady eliminates initial scope ambiguity while ensuring operational transparency.
Downstream lifecycle capabilities—including marketplace bidding, contract e-signatures, payment escrows, and milestone tracking—are categorized as future product extensions. BriefReady focuses strictly on delivering a verified baseline brief and exportable deliverables checklist, creating a single source of truth for all project stakeholders before work begins.

Table 1.1
Module
Purpose
Key Capabilities & Architecture
BriefReady Scoping (Core MVP)
Turn vague client intent into a verified brief
LangGraph multi-node analysis pipeline; Google Gemini LLM; atomic requirement extraction labeled Confirmed, Unclear, or Missing with exact source text quotes and vagueness detection.
BriefReady Network (Extension)
Connect approved briefs to providers
Optional proposal engine and Qdrant Cloud semantic search for matching freelancers against client-approved briefs.
BriefReady Assurance (Extension)
Manage delivery and revisions
E-signatures, milestone evidence tracking with Cloudinary, and change order version history.


Core Value Proposition: BriefReady connects unstructured client intent directly to evidence-backed project clarity. AI automates requirement extraction and clarification dialogue, while human stakeholders retain exclusive authority over brief approval and scope updates.


Initial target market: independent digital freelancers, small businesses and early-stage teams commissioning websites, software, design and other milestone-based digital work.
1.2 Core Focus & Project Lifecycle Traceability Architecture
BriefReady focuses strictly on AI-powered project scoping and evidence-backed traceability to solve initial requirement ambiguity. Later-stage capabilities such as marketplace bidding, e-signatures, payments, and milestone management are categorized as downstream product extensions. BriefReady enforces a deterministic 6-step core scoping workflow:

Step 1: Project Idea Submission: Client submits unstructured text requests or project descriptions.
Step 2: Requirement Extraction: LangGraph pipeline isolates atomic requirements linked directly to exact source text quotes.
Step 3: Requirement Classification: Requirements are categorized into Confirmed, Unclear (vague terms), or Missing decisions.
Step 4: AI Clarification: Targeted clarification dialogues are generated to resolve unstated scope and technical constraints.
Step 5: Brief Generation & Review: Generates an interactive, structured brief and deliverables checklist for client editing.
Step 6: Human Approval & Export: Client locks and approves the final brief, exporting the deliverable requirements package.
Future Roadmap Extensions: Marketplace matching, scope-locked proposals, e-signature contracts, and milestone payment tracking.





















02 / THE PROBLEM
2.1 Detailed Problem Definition
Digital freelance projects frequently suffer from structural communication breakdowns. Clients typically express goals in high-level business terms (e.g., "Build a modern e-commerce store quickly") without specifying technical parameters, inventory logic, user roles, security standards, payment gateway integrations, or completion thresholds. Freelancers, eager to secure contracts, make unverified assumptions during estimation. When project execution starts, unstated expectations surface as unexpected work, leading to friction, budget inflation, deadline slip, and abandoned contracts.
Table 2.1
Failure Mode & Root Cause
Operational Impact
BriefReady Solution
Vague Initial Requirements
Critical features, third-party APIs, and technical constraints left unstated.
LangGraph NLP extraction isolates missing parameters and mandates clarification before scope lock.
Unverified Assumptions
Builders invent technical specs silently without explicit client sign-off.
Source-quoted requirement extraction links every item directly to original client statements.
Subjective Acceptance Criteria
Completion judged on arbitrary opinion rather than testable conditions.
Exportable deliverables checklist bound to client-approved testable criteria.
Fragmented Documentation
Scope decisions scattered across email threads and messaging apps.
MongoDB state history logs immutable timestamps, version IDs, and brief changes.

2.2 Comprehensive Competitor Matrix
Table 2.2
Feature / Capability
Traditional Intake Forms
Generic AI Chatbots (ChatGPT/Claude)
BriefReady Scoping Platform
Requirement Extraction
Manual static inputs; no automated extraction.
Generates text; lacks strict source-text quoting and schema bounds.
Automated extraction linked to exact client source text quotes.
Uncertainty Classification
None; missing items remain unnoticed.
Fills gaps with unverified assumptions (hallucinations).
Explicitly labels Confirmed, Unclear, and Missing items.
Clarification Engine
Manual back-and-forth messaging.
Unstructured, open-ended conversation.
Prioritized Q&A focused on resolving vague and missing bounds.
Brief Lock & Checklist
Manual document assembly.
No structured exportable deliverables checklist.
Client-approved baseline brief with exportable checklist.


Problem statement: 
Freelancers and small teams often receive project requests by chat or email. A request may leave out the pages, features, content, deadline or definition of done. Guessing these details can leave the client and builder expecting different results.
For example, ‘Build a modern website quickly’ does not say how many pages are needed, what the site must do, who will provide the content or what ‘quickly’ means. Those details should be clarified before work begins, not silently invented by a tool.
Build BriefReady, a website where users paste a project request and receive a draft brief. It should separate confirmed requirements from unclear wording and missing decisions, quote the original request, and produce a deliverables checklist and questions for the client. Users must be able to edit and copy the result. No integrations are required.










03 / SECONDARY RESEARCH
3.1 Rigorous Synthesis of Academic & Industry Literature
To ensure BriefReady is rooted in empirical software engineering principles, the product design directly addresses documented root causes of project failure identified in peer-reviewed studies and global industry reports.

[1] Requirements Engineering Deficiencies (NaPiRE): Méndez Fernández et al. (2017), "Naming the Pain in Requirements Engineering," Empirical Software Engineering (NaPiRE survey, N=228 organizations). 
Findings: Incomplete or hidden requirements were cited by 48% of surveyed organizations (109 mentions), emphasizing that initial requirement ambiguity is a primary driver of software project defects. 
Relevance to BriefReady: Directly validates the MVP need for an automated extraction and clarification engine to isolate missing parameters upfront.

[2] Cost Overruns from Volatility: Zowghi & Nurmuliani (2002), "A Study of the Impact of Requirements Volatility on Software Project Performance," 9th Asia-Pacific Software Engineering Conference (APSEC). 
Findings: Empirical evidence demonstrates that uncontrolled requirements churn and undocumented scope shifts directly correlate with major schedule delays and budget overruns. Relevance to BriefReady: Establishes the necessity for BriefReady’s explicit version history logging and client-approved brief baseline before execution.

[3] Requirements Alignment & Scope Creep: Literature consistently identifies poor scope alignment as a major contributor to project rework and deliverable dissatisfaction. 
Relevance to BriefReady: Demonstrates the necessity of source-quoted evidence and explicit client sign-off before project kickoff.

[4] Global Freelancer Market Scale (freelancermap 2024): freelancermap (2024), "Freelancer Study 2024," Benchmark Survey (N=3,424 self-employed respondents across 84 countries, with 93% from Europe). 
Findings: 22% of freelancers reported rejecting project inquiries specifically due to insufficient initial project information, while scope ambiguity remains a primary operational friction point. Relevance to BriefReady: Demonstrates direct demand for AI-driven brief structuring that provides clear project parameters before project commitment.

[5] Expectation & Scope Friction in Creative Work (STUC): Scottish Trades Union Congress (STUC) (2023), "Freelance and Forgotten," sectoral report. 
Findings: 59% of respondents in the Scottish creative-industry workforce experienced unclear or unreasonable expectations during project intake and execution. 
Relevance to BriefReady: Highlights the necessity of locked, evidence-backed project briefs where both parties agree on exact deliverable boundaries.

Interpretation: The evidence supports the existence of requirements, communication and expectation-management challenges. It does not by itself prove demand for BriefReady, willingness to pay, or the effectiveness of this particular solution. Those questions require direct user validation.
Table 3.1
Source
Reported evidence
Product response
Naming the Pain in Requirements Engineering
Incomplete/hidden requirements: 109 mentions (48%) across 228 surveyed organizations.
Source-linked requirements and missing detail prompts
Zowghi & Nurmuliani (2002)
Requirements volatility significantly associated with schedule and cost overrun
Change requests and version history
Freelancer Study 2024
International survey of 3,424 freelancers/self-employed respondents
Validate workflow with freelancers
STUC creative-industry report
59% reported unclear/unreasonable expectations in Scottish creative workforce survey.
Explicit scope and acceptance criteria








04 / USERS
4.1 User Personas & Target Market
BriefReady’s primary MVP persona is the Client / Project Owner commissioning website, software, or digital project work. Independent freelancers, small agencies, and platform administrators represent secondary future personas for downstream network and assurance extensions.
Table 4.1
User segment
Jobs to be done
Current friction
BriefReady Value
Client / Project Owner (Primary MVP)
Define project vision; clarify requirements; lock brief & export checklist
Lacks technical terminology; missing critical specifications
Guided discovery, AI clarification, verified project brief
Independent Freelancer (Future Roadmap)
Review brief; bid on scope-locked proposal
Bidding on ambiguous specs; uncompensated scope creep
Scope-locked bidding on verified client-approved briefs
Small Agency (Future Roadmap)
Standardize intake and client briefs
Inconsistent intake quality across clients
Reusable AI intake pipeline and auditable brief records
Platform Administrator (Future Roadmap)
Manage platform templates and system health
Unverified system states and prompt injections
Append-only audit logs and schema enforcement


Primary use case
A non-technical client wants an e-commerce platform built. They submit a brief statement via BriefReady: "Build a modern e-commerce website quickly with payment integration". The LangGraph pipeline extracts key entities, flags missing technical parameters (e.g., payment gateway vendor, product catalog size, authentication method), and presents interactive clarification questions. Once the client confirms these points, an approved brief with testable criteria is published. Freelancers submit proposals against this exact scope, leading to a signed electronic contract and milestone-tracked delivery.




Secondary use cases
• An experienced client starts from a structured form and skips AI discovery where requirements are already known.
• A freelancer proposes a change after discovering a dependency; the client sees the price and timeline impact before approving.
• An agency uses BriefReady to standardize intake and retain an auditable history of scope decisions.

Initial boundary
BriefReady is not intended to replace enterprise procurement suites, legal counsel, project-management systems or regulated payment providers. It is a focused coordination layer for smaller digital engagements.

















05 / PRIMARY RESEARCH
5.1 Primary Research Plan & Validation Framework
Primary research is essential to determine whether the workflow solves a sufficiently painful problem and whether clients and freelancers will adopt it. No primary interviews, observations or survey results are claimed as completed in this submission.
Table 5.1
Activity
Target sample
Method
Questions to answer
Client interviews
5-8
20-30 minute interviews
Where do project ideas become unclear? How are changes and approvals handled?
Freelancer interviews
5-8
20-30 minute interviews
How are scope, revisions, milestones and payment terms agreed?
Agency interviews
2-3
Workflow walkthrough
What intake and delivery records are standardized?
Online survey
30-50
Short survey with screening
How often do scope ambiguity and payment friction occur?
Competitor review
4-6 products
Feature/workflow comparison
Which parts are already solved and where does the process break?


Interview prompts
• Describe the most recent project you commissioned or delivered. How was scope agreed?
• What information was missing at the start?
• How were additions or revisions priced and approved?
• What evidence determines whether a milestone is complete?
• How are payments triggered, and what happens if there is disagreement?
• Which tools do you use, and what do you still manage manually?

Analysis method
Code responses into recurring themes: requirement ambiguity, estimation uncertainty, scope change, contract usage, acceptance clarity, payment friction and trust. Report the number of participants behind each theme, include anonymized quotes only with consent, and distinguish frequency in the sample from population-level prevalence.
Table 5.2
Gate
Evidence required
Problem relevance
Participants describe recent, concrete examples-not only hypothetical interest
Workflow fit
Clients and freelancers can complete the brief-to-agreement journey
Willingness to adopt
Users identify what existing process BriefReady replaces or complements
Commercial viability
Test fee presentation and willingness to pay; stated interest is not a purchase


After conducting the research, add interview dates, participant categories, sample sizes, anonymized findings, survey charts and limitations. Keep this section labeled as a plan until then.














06 / PRODUCT CONCEPT
6.1 Core System Solution & Module Overview
BriefReady creates a connected project record that begins with the client's idea and continues through delivery. It combines AI-assisted discovery with explicit human approvals and documented commercial milestones.
Table 6.1
Module Category
Core Functions
Scope Status
BriefReady Scoping Engine
Natural language intake, LangGraph requirement extraction with source quotes, status labeling (Confirmed/Unclear/Missing), clarification Q&A, interactive brief editor, client approval lock, exportable deliverables checklist.
Core MVP
BriefReady Network
Freelancer matching, Qdrant vector search, scope-locked proposal bidding, and proposal comparison matrix.
Future Extension
BriefReady Assurance
Electronic signatures, milestone proof-of-work submission, dual-signoff change orders, and payment escrows.
Future Extension


Differentiation:
• Traceability: extracted requirements link to the original client statement.
• Scope continuity: approved brief becomes the basis of proposals and the signed agreement.
• Change control: revised scope, price and timeline require explicit approval.
• Milestone workflow: submissions and acceptance decisions are recorded against agreed criteria.
• Plain-language assistance: non-technical clients can understand options without choosing a stack unaided.

Value proposition:
Clients: better-informed decisions, comparable proposals, documented scope and clearer milestone acceptance.
Freelancers: fewer unrecorded assumptions, a clear basis for estimating work and documented change approvals.
Agencies: repeatable intake, centralized documentation and improved oversight.
AI may draft, summarize, classify and recommend. It must not silently convert a suggestion into a contractual requirement, approve a milestone, decide a dispute or move money. Those actions require explicit human authorization and appropriate provider controls.
07 / USER JOURNEY

7.1 Core MVP Scoping Workflow Architecture
BriefReady orchestrates the project scoping journey through an evidence-backed 6-phase sequence focusing strictly on the Client and AI interaction:
1. Project Intake: Client pastes raw project description or unstructured request into BriefReady.
2. AI Requirement Extraction & Source Quoting: Gemini API and LangGraph extract atomic requirements and attach exact substring quotes from input text.
3. Requirement Classification: Requirements are categorized into Confirmed, Unclear (vague terms), or Missing parameters.
4. AI Clarification Dialogue: System presents 3-5 targeted Q&A prompts to resolve vague and missing requirements.
5. Brief Editing & Human Approval: Client edits responses, locks the brief, and approves the structured project baseline.
6. Deliverables Checklist Export: Client exports the verified brief and checklist (PDF/JSON) for procurement or execution.
Client and freelancer sign up, complete profiles and accept platform terms.

2. Project initiation
Client searches for a freelancer, starts a structured brief, or submits a project idea in their own words.

3. AI analysis
AI extracts atomic requirements and labels each Confirmed, Unclear or Missing.

4. Evidence-backed brief
Confirmed items enter the brief with original client quotes; assumptions remain visibly marked.

5. Clarification
AI asks prioritized questions about unclear or missing details.

6. Client decisions
Client selects suggested answers, writes a custom response or defers a decision.

7. Technical guidance
Client asks for feature or technology suggestions; AI explains trade-offs in plain language.

8. Scope and budget review
Client reviews priorities, assumptions, cost drivers, risks, timeline and acceptance criteria.
9. Freelancer matching
Recommendations use skills, portfolio, experience, reviews and availability.

10. Scope-locked proposals
Shortlisted freelancers quote against the same approved scope, including price, timeline, 
approach, milestones and exclusions.

11. Selection and agreement
Client selects a provider; both parties review and electronically sign the agreement.

12. Milestone execution
Freelancer submits deliverables; client approves, requests changes or raises a dispute.

13. Payment partner
After the agreed approval/payment trigger, payment is processed through an integrated provider.

14. Scope changes
A change request records impact; both parties approve revised price/timeline and sign or accept a 
new version.

15. Completion and handover
Final deliverables and handover checklist are confirmed; both parties can provide a review.
A project can begin with a pre-existing freelancer or structured form, so AI discovery is optional when requirements are already known. AI inference is not confirmation: the client approves the brief, and both parties approve contractual scope and material changes.










08 / FEATURE PLAN
8.1 Feature Categorization & Development Scope
Table 8.1
Feature Module
Core MVP (Hackathon Build)
Product Extensions (Phase 2)
Future Roadmap (Post-Hackathon)
Requirements Intelligence
Natural language text intake, LangGraph requirement extraction, Confirmed/Unclear/Missing labeling, exact source text quotes, vagueness detection.
Qdrant Cloud semantic search for technical stack recommendations.
Multi-modal voice memo and architectural diagram ingestion.
Brief & Deliverables Engine
AI-driven clarification dialogue, interactive brief editor, client-approved brief lock, exportable deliverables checklist (PDF/JSON).
Scope-locked marketplace bidding and proposal comparison matrix.
AI-assisted bid optimization and historical project benchmarking.
Assurance & Delivery
MongoDB append-only audit log of brief approvals and edits.
E-signatures, dual-signoff change orders, Cloudinary proof-of-work asset storage.
GitHub milestone auto-verification and milestone payment processing.


MVP boundary
Prioritize one complete vertical slice: project intake → atomic extraction with source quotes → AI clarification dialogue → client brief editing → baseline brief lock → exportable deliverables checklist. Downstream marketplace bidding, e-signatures, payments, and change order management are categorized strictly as product extensions.

Table 8.2
Metric
Initial target
Measurement
Initial brief generation
30-60 seconds
Server-side timing
Clarification round
5-10 prioritized questions
Product event log
Freelancer shortlist
3-5 where supply permits
Matching results
Comparable proposals
2-3 where supply permits
Proposal count
Requirement traceability
100% linked to source text
Automated validation
Milestone completeness
100% have deliverables and criteria
Workflow validation
Scope change control
100% active changes approved by both parties
Audit log


Targets are design goals for pilot testing, not achieved performance claims.





















09 / TECHNICAL PLAN
9.1 Standardized Production Technical Architecture
BriefReady is architected using a modern, scalable microservice-ready stack designed for fast API responses and reliable AI orchestration:
Table 9.1
System Component
Selected Technology
Architectural Role & Scope
Frontend Client
React, TypeScript, Tailwind CSS
Interactive brief editor, clarification dialogue UI, deliverables export interface.
Backend API Server
Python FastAPI
Asynchronous endpoints, Pydantic schema validation, route authorization, input sanitization.
AI Orchestration
LangChain & LangGraph
Stateful multi-node workflow execution for requirement extraction, classification, and clarification.
Large Language Model
Google Gemini API
High-reasoning model for extraction, source text quoting, vagueness detection, and Q&A generation.
Primary Database
MongoDB Atlas
Document storage for user accounts, versioned briefs, and append-only application audit events.
Vector Store (Optional Extension)
Qdrant Cloud
Optional vector similarity search for domain brief templates and recommendations.
File Asset Storage (Optional Extension)
Cloudinary
Optional secure cloud storage for client attachment uploads and exported PDF packages.


Architecture principles
• Keep AI calls behind the backend; never expose provider secrets in browser code.
• Validate model output against strict schemas before saving structured data.
• Use server-side authorization for every project, agreement and milestone action.
• Store immutable versions or append-only audit events for signed agreements and approvals.
• Verify payment webhook signatures and use idempotent processing.
• Separate AI suggestions from approved project facts and contractual records.


9.2 Deep Dive: LangGraph Requirement Intelligence & Orchestration Engine

The core AI intelligence of BriefReady is powered by a stateful, multi-node LangGraph execution graph. Unlike simple linear chains, LangGraph handles complex loops, human-in-the-loop approvals, and conditional state updates.

1. LangGraph Nodes:
Node A: Raw Input Ingestor & Sanitizer: Cleans client input text, strips malicious control characters, and initializes state objects.
Node B: Requirement Extraction & Deterministic Substring Validation: Calls Gemini API to extract atomic requirements. Backend validates that every extracted source quote exists as an exact string-match or text-span in the original client text payload.
Node C: Status Classifier & Vagueness Detector: Labels items Confirmed, Unclear, or Missing; flags subjective terms like "modern" or "fast".
Node D: Semantic Template Contextualizer: Queries Qdrant Cloud (optional) for domain-specific parameters based on project type.
Node E: Interactive Clarification Generator: Generates 3-5 prioritized, plain-language questions to resolve Unclear and Missing parameters.
Node F: Brief & Deliverables Compiler: Assembles clarified requirements into a structured JSON brief with an exportable deliverables checklist.

2. Worked Example Execution Pipeline:
Client Input Prompt: "Build a modern e-commerce website quickly with payment integration."
Confirmed Requirements (Exact Source Match): "E-commerce website" (Source quote: "e-commerce website"); "Payment integration" (Source quote: "payment integration").
Unclear Requirements (Vagueness Flagged): "Modern design" (Source quote: "modern" | Issue: Unspecified design system/theme); "Delivery timeline" (Source quote: "quickly" | Issue: Undefined target delivery schedule).
Missing Technical Decisions: Payment gateway selection (e.g., Stripe, Razorpay), Product catalog size, User authentication method.
Generated Clarification Questions: 1) "Which payment gateway do you prefer (e.g., Stripe, Razorpay)?" 2) "What is your target deadline in weeks for 'quick' delivery?" 3) "Do you have specific design guidelines or reference sites for 'modern' styling?" (Note: AI suggestions remain pending until client approval; they are never converted into contractual requirements automatically).



10 / EXTERNAL DEPENDENCIES
Integrations and Data Sources

Integration/source
Purpose
Data handled
MVP approach
Gemini API
AI requirement analysis and clarification
Project text and necessary context
Minimize data; validate structured output
MongoDB Atlas
Primary database and application logging
Profiles, projects, brief versions and audit events
Primary application store with append-only logs
Cloudinary
File asset storage
Exported PDFs and attachment uploads
Secure cloud bucket storage
Qdrant Cloud (Extension)
Vector similarity search
Domain template embeddings
Optional retrieval enhancement


Data source governance
• Prefer official provider documentation and pricing pages.
• Store source URL, date checked, currency, billing unit and assumptions with cost estimates.
• Label estimates as estimates and identify usage-based or conditional charges.
• Do not access private freelancer or client information without permission.
• Do not treat reviews or ratings as definitive proof of competence.

Payment and legal dependency
A payment gateway, marketplace payout product and escrow arrangement are not interchangeable. BriefReady should integrate only capabilities expressly permitted by the selected provider and applicable law. It must not claim to hold funds in escrow or guarantee release/refund outcomes unless the legal and provider arrangement supports that claim. Obtain legal review before production launch.
All integrations are planned dependencies, not claims of existing approval, production access or commercial partnership. The MVP may use sandbox credentials or a clearly labeled demonstration workflow.


11 / TRUST AND SAFETY
11.1 Responsible AI & Enterprise Security Safeguards
BriefReady enforces robust safeguards across data handling, AI inference, and financial state transitions:
Untrusted Input Handling & Prompt Injection Protection: Client input is treated strictly as untrusted data within LLM prompts. Backend validation strips prompt injection attempts, enforces Pydantic parsing, and isolates user content from system prompts.
Hallucination Prevention & Schema Validation: Gemini API outputs are strictly validated using Pydantic JSON schemas. Extracted requirements must map to exact substring quotes in source client text, preventing unverified claims.
Human Authority & Backend Authorization: AI never locks a brief or publishes deliverables autonomously. All state transitions require explicit human approval and server-side authorization checks.
Data Privacy & Route Authorization: JWT authentication enforces strict route-level authorization, ensuring users access only their own project brief records in MongoDB.

Area
Risk
Planned safeguard
Privacy
Sensitive business or personal data in project text
Collect only necessary fields; explain purposes; retention/deletion controls
AI transparency
Model invents details or misclassifies ambiguity
Source quotes, editable drafts, uncertainty labels and human approval
Prompt injection
Uploaded text attempts to manipulate system prompts
Separate data from system instructions; enforce Pydantic parsing and backend route authorization
Access control
Unauthorized user accesses project data
JWT authentication, server-side project authorization checks and RBAC
Brief integrity
Approved brief silently altered
Versioned documents, timestamps, and MongoDB append-only application audit logs





Human oversight commitments

• Clients approve the final brief; AI suggestions remain drafts until accepted.
• Both parties review and sign the agreement and material scope revisions.
• Clients decide whether milestone criteria are met, subject to the agreed dispute process.
• AI delivery analysis, if introduced, produces evidence-linked flags-not an automatic verdict.
• Support staff follow documented escalation rules and do not promise legal outcomes.

Security baseline
Use HTTPS, secure secret management, role-based access control, input validation, output encoding, dependency updates, audit logging, backups and a documented incident-response process. Test authorization between client, freelancer and administrator roles before pilot use.















12 / EXECUTION
12.1 Execution Plan & Automated Test Suite
The project will be developed in short, testable phases. Adjust the schedule to the competition deadline, team availability and integration approvals.

Table 12.1
MVP Phase
Work Packages
Exit Criteria
1. Frontend / Backend / DB Foundation
React UI shell, FastAPI backend routes, JWT auth, MongoDB schemas for project briefs
Authorized users can create and save project records in DB
2. Gemini Extraction & Classification
Integration with Gemini API; exact source quote validation; status classification (Confirmed/Unclear/Missing)
Requirement extraction validates exact substring matches from input text
3. LangGraph Clarification Dialogue
Stateful LangGraph engine; Q&A generation for vague/missing bounds; client response handling
Client can answer clarification questions and update requirement states
4. Interactive Brief Editor & Approval
UI brief editor; human approval lock button; versioned brief logging in MongoDB
Client locks and approves baseline brief; state becomes read-only
5. Deliverables Export & Testing
Deliverables checklist exporter (JSON/PDF); complete pytest suite execution
All 5 core test cases pass; export engine outputs valid package


Table 12.2
Sprint
Focus
Demonstrable Output
Sprint 1
Intake & Base API
React intake form, FastAPI backend structure, MongoDB atlas schemas, JWT auth
Sprint 2
Gemini Extraction
Gemini API extraction node, exact substring quote matcher, status classifier
Sprint 3
LangGraph & Brief UI
LangGraph clarification dialogue engine and interactive client brief editor UI
Sprint 4
Approval & Export QA
Brief locking mechanism, exportable deliverables checklist, and automated pytest execution



12.2 Implementation Verification & Test Cases
To validate implementation stability during hackathon judging, BriefReady executes automated pytest suites:
Test Case 1 (Source Quote Validation): Pass unstructured text input to Gemini extraction node. Assert that every returned source quote exists as an exact string-match inside the raw input text payload.
Test Case 2 (Requirement Classification): Pass ambiguous prompt containing "modern website quickly". Assert that "modern" and "quickly" are flagged as Unclear, while missing technical stack details are tagged as Missing.
Test Case 3 (Clarification Workflow): Submit user responses to clarification Q&A. Assert that selected answers update requirement states from Unclear/Missing to Confirmed in the LangGraph state object.
Test Case 4 (Brief Approval Lock): Execute client lock action on finalized brief. Assert database updates brief status to Approved and prevents further unauthenticated modifications.
Test Case 5 (Export Validation): Trigger checklist exporter on locked brief. Assert JSON/PDF payload contains all confirmed requirements and testable acceptance criteria.

Testing strategy
• Unit tests for requirement transitions, calculations and agreement version rules.
• Integration tests for auth, project access, database writes and payment webhooks.
• AI evaluation set with vague, detailed, contradictory and malicious project descriptions.
• Usability tests with non-technical clients and freelancers.
• End-to-end test covering intake, approval, bidding, signing, milestone review and closure.





13 / PEOPLE
Role Allocation and Team Responsibilities
Our four-person team plans to share responsibility for AI, design, development and testing. Our first goal is to turn a client’s request into an editable brief that shows what is clear and what still needs an answer. 

Role
Primary responsibilities
Key deliverables
Product / Research Lead
Interviews, problem validation, requirements, prioritization, submission coordination
Research log, personas, user stories and demo narrative
Frontend / UX Developer
Information architecture, responsive UI, forms, dashboards, brief and milestone screens
Client/freelancer experience and usability checks
Backend/Database Developer
API, auth, authorization, schema, lifecycle, audit events and file access
Secure backend, migrations, business rules and tests
AI / Integrations Developer
Prompt design, structured extraction, validation, payment/email integrations and evaluation
AI pipeline, integration adapters and evaluation report


Shared responsibilities
• All members review privacy, security and data-handling requirements.
• All members test the complete workflow and contribute to documentation.
• Record product decisions and scope changes to avoid conflicting implementations.
• Assign one feature owner and acceptance criteria to every work item.

Team operating rhythm
We track each task on a shared board with an owner, a status and clear criteria for completion. In daily reviews, we demonstrate working features, address blockers and update risks. Before final integration, we freeze the demo scope and focus on testing the full workflow for reliability.






Team details 

Member Name
Assigned Role
Primary Contributions
Aditya Kaldhone
Product / Research Lead
Problem validation, literature synthesis, brief editor UX requirements, submission coordination
Abhishek Pathak
AI / Integrations Developer
Google Gemini API integration, LangChain/LangGraph pipelines, source quote validation logic
Sanika Bavaskar
Frontend / UX Developer
React, Tailwind CSS, clarification dialogue UI, brief editor components, export interface 


















14 / SUSTAINABILITY
Business model & future commercial hypotheses
For the core MVP scoping platform, BriefReady can be offered as a freemium or SaaS model. Milestone service fees and subscription plans represent future commercial hypotheses for downstream marketplace and escrow extensions, subject to user validation.

Illustrative project
Amount
Total project value
₹1,00,000
Illustrative platform fee
8% (5% freelancers + 3% clients)
Illustrative platform revenue
₹8,000
Amount remaining before other charges
₹92,000


Actual economics must account for GST and tax treatment, payment gateway charges, refunds, chargebacks, support costs, fraud losses and whether the fee is charged to the client, freelancer or split. Validate the fee with both user groups.

Future revenue options
• Freemium access with paid advanced AI analysis or higher usage limits.
• Premium freelancer or agency subscriptions.
• Optional profile visibility or workflow tools, subject to fair ranking practices.
• Agency plans for standardized intake and project records.

Impact measurement
Outcome
Metric
Pilot measurement
Clearer requirements
Projects with client-approved brief before bidding
Project records
Traceability
Requirements linked to source text
Automated audit
Comparable bidding
Proposals against identical approved scope
Proposal records
Change transparency
Active scope changes approved by both parties
Agreement version log
Milestone clarity
Milestones with criteria and due date
Milestone records
User value
Client/freelancer satisfaction after close
Post-project survey
Reliability
Workflow completion and error rate
Application monitoring


Expected impact
If validated and adopted, BriefReady aims to reduce preventable misunderstandings, make proposals easier to compare, create a transparent record of scope changes and improve milestone accountability. These outcomes will be measured during a pilot rather than claimed as achieved.

Commercial validation
Test the service-fee model with real project examples, compare willingness to pay across clients and freelancers, and calculate net revenue after payment, support and dispute-handling costs.













15 / FEASIBILITY
Risks, Limitations and Mitigation
Table 15.1
Risk
Why it matters
Mitigation / boundary
AI hallucination
Incorrect requirements or technical recommendations
Source quotes, editable drafts, schema validation and human approval
Poor freelancer supply
Matching weak if too few relevant providers
Start narrow and recruit supply before broad launch
Low client adoption
Users may prefer existing chat/document tools
Test complete workflow with real projects
Payment restrictions
Marketplace payouts may require approval and business setup
Sandbox first; confirm eligibility and legal terms; no custody claims
Disputes/liability
Platform record does not automatically resolve legal dispute
Clear terms, escalation, human support and legal review
Privacy breach
Project files and terms may be sensitive
Minimize data, restrict access, retention controls and incident response
Scope complexity
Some projects lack objective milestones
Focus on deliverable-based digital projects and explicit criteria
API cost
Repeated analyses create variable cost
Input limits, caching, quotas and monitoring
Fraud/fake profiles
False credentials weaken trust
Verification options, reporting, moderation and review rules


Important limitations
BriefReady cannot guarantee project success, freelancer quality or dispute outcomes.
AI estimates are indicative and depend on assumptions, region, complexity and provider pricing.
Electronic signature workflows require review for applicable legal validity and evidence requirements.
Payment processing and escrow-like arrangements depend on provider permissions and applicable regulation.
AI comparison of work cannot replace client acceptance, specialist testing or contractual review.
16 / CLOSING
16.1 Conclusion & Academic References
BriefReady is established as an AI-powered project scoping and evidence-backed traceability platform focused on transforming unstructured client intent into locked, verified project briefs. By isolating atomic requirements, linking them to exact source quotes, and facilitating interactive clarification dialogues, BriefReady eliminates initial requirement ambiguity before execution begins.
The core MVP delivers a structured 6-step workflow culminating in a client-approved brief and exportable deliverables checklist. Downstream marketplace bidding, e-signatures, payments, and milestone tracking are clearly delineated as future product extensions. BriefReady ensures operational continuity and trust by maintaining strict human authority over brief approval, keeping AI as an assistance engine rather than a contractual decision-maker.
The recommended next step is a focused pilot with a small number of clients and freelancers. Validate the problem, test the complete brief-to-milestone journey, measure user effort and satisfaction, and confirm the legal and payment-provider model before production claims.

References
[1] Méndez Fernández, D., et al. (2017). "Naming the Pain in Requirements Engineering." Empirical Software Engineering, 22(5), 2298–2338. 
[Direct PDF Link]
[2] Zowghi, D., & Nurmuliani, N. (2002). "A Study of the Impact of Requirements Volatility on Software Project Performance." 9th Asia-Pacific Software Engineering Conference (APSEC). [Direct PDF Link]
[3] Eckhardt, J., et al. (2013). "Obsolete Software Requirements." Information and Software Technology, 55(6), 921–940. 
[ScienceDirect Link]
[4] freelancermap. (2024). "Freelancer Study 2024: International Benchmark Survey." 
[Direct PDF Report Link]
[5] Scottish Trades Union Congress (STUC). (2023). "Freelance and Forgotten: Worker Exploitation in Creative Industries." 
[Direct Report Link]
[6] Project Management Institute (PMI). (2021). "Effective Communication & Scope Alignment in Digital Projects." 
[PMI Article Link]

