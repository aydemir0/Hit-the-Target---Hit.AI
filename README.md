# Hit.AI — Evidence-Based AI Career Intelligence & Application Workspace

Hit.AI is a full-stack AI Career Engineering platform that helps software candidates evaluate job postings with structured evidence states, parse and version resumes (PDF/DOCX/Text) with tenant-isolated semantic RAG retrieval, generate fact-checked cover letters, practice rubric-scored technical and behavioral interviews, optimize LinkedIn profiles without scraping, and manage their end-to-end application pipeline.

- **Portfolio Case Study & 3–5 Min Demo Script:** [`docs/PORTFOLIO_CASE_STUDY_AND_DEMO_SCRIPT.md`](docs/PORTFOLIO_CASE_STUDY_AND_DEMO_SCRIPT.md)
- **Phase 0 Audit & Verified Defect Inventory:** [`docs/ENGINEERING_DEFECT_INVENTORY.md`](docs/ENGINEERING_DEFECT_INVENTORY.md)
- **45-Case V3 Evaluation Report (JSON):** [`docs/evals/HITAI_V3_EVAL_REPORT.json`](docs/evals/HITAI_V3_EVAL_REPORT.json)
- **RAG vs. Direct Profile Benchmark (JSON):** [`docs/evals/RAG_VS_DIRECT_BENCHMARK.json`](docs/evals/RAG_VS_DIRECT_BENCHMARK.json)

---

## Implemented Product Capabilities

| Route | Module | Key Capabilities |
| --- | --- | --- |
| `/` | **Workspace Dashboard** | Real-time pipeline metrics, deadline & follow-up reminders, recent AI analysis log, active CV/RAG status |
| `/profile` | **CV & RAG Intelligence** | PDF (`.pdf`), Word (`.docx`), and pasted text parsing; human-in-the-loop extraction review; versioned resumes (`v1..vN`); 128-d semantic RAG chunk inspector with citations |
| `/prioritize` | **Job Prioritizer** | `MATCHED / CONTRADICTED / UNKNOWN / NOT_APPLICABLE` requirement matrix, mandatory vs. preferred separation, deterministic policy guardrails, 1-click Save to Tracker |
| `/applications` | **Job Application Tracker** | Add, edit, search, status filter, 5-mode sort, deadlines, interview dates, follow-up alerts, saved job descriptions, linked AI decisions, safe JSON import/export |
| `/cover-letter` | **Cover Letter Generator** | Saved-job selector, tone (`professional`, `confident`, `concise`) & length controls, verified evidence provenance, unverified-skill omission audit, inline editor, `.txt`/`.md` export |
| `/interview` | **Interview Simulator** | Role-specific technical & behavioral question sets, 4-axis rubric evaluation (`/20`), weakness coaching, targeted follow-up questions, session history |
| `/linkedin` | **LinkedIn Optimizer** | Fact-preserving headline & About rewrites + section diagnostics from user-supplied text (zero unauthorized scraping) |
| `/career` | **Career Development** | Verified skill gap analysis across 5 engineering tracks or custom job postings, cross-role comparisons, interactive 3-phase milestone roadmap, CV improvement tips |
| `/analysis` | **Career Analysis Chat** | Streaming career assistant with generative UI `inspectJobPosting` tool, cancellation, and error recovery |
| `/settings` | **Auth, Account & Privacy** | Supabase Auth / isolated multi-account switcher, idempotent `localStorage` tracker migration, AI consent toggle, JSON data export & permanent account erasure |
| `/health` | **Observability & Health** | Live provider/failover status, correlation IDs, p50/p95 latency, token usage, and estimated USD cost metrics |

---

## System Architecture

```mermaid
flowchart TD
    UI["Next.js 16 App Router Workspace (Desktop Sidebar + Accessible Mobile Drawer)"]
    Guard["Security Layer: Zod Validation + Role Allowlist + Distributed Rate Limit + Concurrency Guard"]
    Engine["Structured Decision Engine (MATCHED / CONTRADICTED / UNKNOWN / NOT_APPLICABLE)"]
    Gateway["AI Provider Gateway (Timeouts + Bounded Exponential Backoff + Schema Validation)"]
    Groq["Primary LLM: Groq (openai/gpt-oss-120b)"]
    Anthropic["Secondary Failover LLM: Anthropic (claude-3-5-sonnet)"]
    Demo["Deterministic Policy & Feature Engine (Explicitly Labeled Offline Mode)"]
    CV["CV Document Parser (PDF / DOCX / Text + Magic-Byte Validation)"]
    RAG["128-d Semantic + Lexical Hybrid RAG Retriever (Strict userId Isolation)"]
    DB["Supabase Auth + PostgreSQL + pgvector (Row Level Security: auth.uid() = user_id)"]

    UI --> Guard
    Guard --> Engine
    Guard --> CV
    CV --> RAG
    RAG --> Engine
    Engine --> Gateway
    Gateway --> Groq
    Gateway -. "Automatic Runtime Failover (429 / 5xx / Timeout / Auth)" .-> Anthropic
    Gateway -. "Zero-Key or Safe Degraded Recovery" .-> Demo
    RAG <--> DB
    UI <--> DB
```

### 1. Evidence-Based AI Decision Policy (`src/lib/ai/decision-engine.ts`)
To resolve the documented V2 evaluation failure (where sparse candidate profiles caused an LLM to output a false `Skip`), Hit.AI separates **requirement extraction & evidence classification** from **natural-language explanation**:
- Every extracted requirement is classified as `mandatory` or `preferred` and assigned one of four states:
  - `MATCHED`: Verified in skills, experience, projects, or retrieved CV chunks.
  - `CONTRADICTED`: Explicitly contradicted by verified candidate evidence (e.g., `Junior / <1 yr` vs. `Senior / 6+ yrs + architecture leadership`, or explicit work-mode/technology exclusions).
  - `UNKNOWN`: Requirement is present in the job posting, and the candidate profile lacks information. **Missing candidate information is never treated as negative evidence.**
  - `NOT_APPLICABLE`: Non-requirement metadata, unsupported ATS percentage requests, or neutralized prompt-injection instructions.
- **Deterministic Decision Invariants (`reconcileAIWithPolicy`)**:
  - `Skip` **requires** at least one verified mandatory `CONTRADICTED` requirement.
  - `Apply` **requires** zero mandatory contradictions and verified coverage of mandatory requirements (missing optional `preferred` skills still permit `Apply`).
  - `Maybe` is enforced whenever mandatory evidence is `UNKNOWN` or partial, emitting concrete `clarificationRequests`.
  - Fabricated ATS match percentages, hiring probabilities, and unverified skill claims are scrubbed automatically.

### 2. AI Provider Failover & Reliability (`src/lib/ai/provider-gateway.ts`)
- **Primary Provider:** Groq (`GROQ_API_KEY`, default model `openai/gpt-oss-120b`).
- **Secondary Runtime Failover:** Anthropic (`ANTHROPIC_API_KEY`, default model `claude-3-5-sonnet-20241022`).
- **Error Classification (`src/lib/ai/error-classifier.ts`):** Classifies `RATE_LIMITED (429)`, `TIMEOUT`, `PROVIDER_UNAVAILABLE (5xx/network)`, `AUTH_INVALID (401/403)`, `SCHEMA_VALIDATION`, and `USER_ABORTED`.
- **Bounded Retries & Cancellation:** Per-attempt `AbortSignal` timeouts (`12s` default) + exponential backoff with jitter. Caller cancellation (`USER_ABORTED`) halts immediately with zero retries and zero failover. Streaming failover occurs strictly pre-commit so partial streams are never duplicated.

### 3. Security, Authentication & PostgreSQL RLS (`supabase/migrations/`)
- **Untrusted Input Framing:** All resumes, job postings, LinkedIn sections, and RAG chunks are wrapped via `frameUntrustedInput` (neutralizing tag-breakout attempts) and pre-screened by `sanitizeAndDetectInjection`.
- **Client Guards (`src/lib/ai/ai-request-guard.ts`):** Enforces 128 KB payload limits, message/char caps, role allowlists (`user | assistant` only — blocks client `system` role injection), per-identity concurrency limits, multi-hop `x-forwarded-for` sanitization, and blocks development `sabotage` / `[[tool-error]]` triggers when `NODE_ENV === 'production'`.
- **Distributed Rate Limiting:** Native Upstash Redis REST pipeline (`INCR` + `PEXPIRE`) for serverless deployments with automatic fail-safe fallback to bounded in-memory sliding windows.
- **Database & Row Level Security:** Versioned migrations in [`supabase/migrations/`](supabase/migrations/) define 12 tables (`user_accounts`, `candidate_profiles`, `candidate_skills`, `candidate_education`, `candidate_experiences`, `candidate_projects`, `resumes`, `resume_chunks`, `job_postings`, `job_applications`, `ai_analysis_results`, `interview_practice_sessions`) with `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `(SELECT auth.uid()) = user_id` policies on `SELECT / INSERT / UPDATE / DELETE`, and a `SECURITY INVOKER` `match_resume_chunks` `pgvector` RPC.
- **Sensitive Data Redaction (`src/lib/security/redaction.ts`):** Masks API keys (`gsk_*`, `sk-ant-*`, `Bearer *`, JWTs), emails, and phone numbers across errors and structured logs. Raw resumes are never logged.

### 4. CV Document Intelligence & 128-d Hybrid RAG (`src/lib/cv/`, `src/lib/rag/`)
- **Document Parsing:** Validates magic file headers (`%PDF-` for PDF via `unpdf`, `PK\x03\x04` OpenXML archive for DOCX via `mammoth`) and enforces a 5 MB upload ceiling.
- **Human-in-the-Loop Extraction:** Deterministically extracts candidate fields with `reviewStatus: 'pending_review'` so users review and edit before activating a new resume version.
- **Hybrid Semantic Retrieval:** Splits resumes by section headings with token overlap, computes L2-normalized 128-dimensional semantic cluster + signed feature-hashed vectors (`vector(128)`), filters strictly by `userId` (+ optional `resumeId`/`section`), combines cosine similarity with lexical technical-term overlap, and emits provenance citations (`[Resume v1 · Experience · Chunk #3]`).

---

## Evaluation & Verified Benchmark Results

> **Important Distinction:** All benchmark metrics below were executed deterministically and via mocked adversarial/failover simulations in this repository (`npm test` and `npm run eval`). Live external LLM evaluations (`npm run eval:live`) require external `GROQ_API_KEY` or `ANTHROPIC_API_KEY` credentials and were **NOT RUN** in the credential-free CI container.

### 1. Decision Engine Benchmark (`data/evals/hitai-eval-dataset-v3.json`)
- **Dataset:** 45 immutable cases (`6 original V2 core` + `22 dev` + `17 held-out`) across 12 categories (strong matches, seniority mismatches, sparse profiles, missing candidate info, ambiguous postings, mandatory vs. preferred, Turkish/English multilingual, prompt injection, hallucinated ATS score requests, contradictory constraints, invalid structured outputs, provider failover/outage, and RAG chunk evidence).
- **Zero File Mutation:** Unlike the legacy V2 runner, `data/candidate-profile.json` is never modified during evaluation runs.

| Metric | Previous V2 Baseline | Verified V3 Suite (`45 cases`) |
| --- | --- | --- |
| Original 6 V2 Core Cases | `5/6 (83.33%)` — Case 3 failed (`Skip` on sparse profile) | **`6/6 (100.00%)`** — Case 3 fixed (`Maybe` + clarifications) |
| Full 45-Case Decision Accuracy | Not measured | **`45/45 (100.00%)`** (`core: 6/6`, `dev: 22/22`, `held_out: 17/17`) |
| False Rejection Rate | `20.0%` (1/5 non-Skip cases) | **`0.00%`** |
| Evidence Faithfulness | Manual spot-check | **`100.00%`** |
| Structured Output Validity | Unasserted | **`100.00%`** |
| Policy Avg / p95 Latency | N/A | **`1.23 ms` / `3.60 ms`** |

### 2. RAG vs. Direct Structured-Profile Comparison (`docs/evals/RAG_VS_DIRECT_BENCHMARK.json`)
Evaluated across 8 multi-section candidate scenarios co-indexed simultaneously in a shared vector store where critical evidence (`PostgreSQL`, `Docker`, `Playwright`, `Kubernetes`, `FastAPI`, `GraphQL`, `Azure`) appeared inside `Experience` or `Projects` prose rather than top-level skill tags:

| Approach | Decision Accuracy | Positive Chunk Recall@3 | Cross-User Leakage | Faithfulness | Avg Retrieval Latency |
| --- | --- | --- | --- | --- | --- |
| Direct Top-Level Profile Only | `25.0% (2/8)` | N/A | `0.0%` | `100.0%` | N/A |
| **Profile + Tenant-Isolated Hybrid RAG** | **`100.0% (8/8)`** | **`100.0% (7/7 positive)`** (`87.5%` all 8) | **`0.0%`** | **`100.0%`** | **`0.273 ms`** |

---

## Testing & Quality Evidence

All checks execute offline in standard CI without requiring paid AI API calls:

- **Unit, Integration & Evaluation Tests (`npm test`):** `23/23` test files, **`97 passed`** (`1 skipped` opt-in live-API suite).
- **Playwright E2E & Multi-Viewport Accessibility (`npm run test:e2e`):** **`7/7 passed`** across mobile (`375×812`), tablet (`768×1024`), and desktop (`1280×900`), verifying **WCAG 2.1 AA (`@axe-core/playwright`) with 0 violations across all 11 routes in light & dark themes**.
- **Static Analysis & Build:** `npm run lint` (**PASS**, 0 warnings/errors), `npx tsc --noEmit` (**PASS**), `npm run build` (**PASS**), `npm audit` (**0 vulnerabilities**).

---

## Local Development & Database Migrations

```bash
git clone https://github.com/aydemir0/Hit-the-Target---Hit.AI.git
cd Hit-the-Target---Hit.AI
npm ci
cp .env.example .env.local
npm run dev
```

### Verification Commands
```bash
npm test            # Run 97 unit, integration, security, RLS, RAG & V3 eval tests
npm run eval        # Regenerate docs/evals/HITAI_V3_EVAL_REPORT.json
npm run eval:live   # Run live-provider evaluation (requires GROQ_API_KEY or ANTHROPIC_API_KEY)
npm run lint        # Run ESLint
npx tsc --noEmit    # Run strict TypeScript check
npm run build       # Verify Next.js production build
npm run test:e2e    # Run Playwright E2E + 11-route WCAG 2.1 AA checks
```

### Production Configuration Checklist
1. **AI Providers:** Configure `GROQ_API_KEY` (primary) and optionally `ANTHROPIC_API_KEY` (automatic runtime failover) in your hosting environment.
2. **Supabase Auth & PostgreSQL (`pgvector`):**
   - Apply [`supabase/migrations/20261225000100_init_hitai_schema.sql`](supabase/migrations/20261225000100_init_hitai_schema.sql) and [`supabase/migrations/20261225000200_rls_policies_and_vector_rpc.sql`](supabase/migrations/20261225000200_rls_policies_and_vector_rpc.sql) via `supabase db push` or the Supabase SQL Editor.
   - Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. **Distributed Serverless Rate Limiting:** Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` so rate limits share state across serverless instances.

---

## Known Limitations
- **Scanned Image-Only PDFs:** `unpdf` extracts text from digital/text-layer PDFs; scanned image-only PDFs without an OCR text layer require pasting CV text or uploading `.docx`.
- **Qualitative Guidance, Not an ATS Score:** Hit.AI intentionally refuses to output fabricated ATS match percentages or hiring probabilities.
- **External Credentials for Cloud Persistence & Live LLMs:** Without Supabase or Groq/Anthropic credentials configured, Hit.AI operates transparently in Local Tenant-Isolated Mode and Deterministic Policy Engine Mode.

## License
MIT License
