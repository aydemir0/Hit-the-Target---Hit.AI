# HIT.AI — Phase 0 Engineering Audit & Verified Defect Inventory

**Baseline Branch:** `origin/main` (`a8b65ba`) — verified 3 commits ahead of `origin/fe09-testing-ci` (`b704939`), 0 commits behind.  
**Development Branch:** `feat/hitai-engineering-upgrade`

## Baseline Check Results (`origin/main`)

| Check | Command | Baseline Status | Notes |
| --- | --- | --- | --- |
| Dependency Install | `npm ci` | PASS | 477 packages audited; 20 vulnerabilities detected (`3 critical, 7 high, 10 moderate`) |
| Unit / Integration Tests | `npm test` | PASS (with P0 Caveat) | 16 files, 65/65 passed, **but** `v2-eval-runner.test.ts` mutates `data/candidate-profile.json` and enforces 0 assertions |
| Linter | `npm run lint` | PASS | 0 warnings, 0 errors |
| TypeScript | `npx tsc --noEmit` | PASS | 0 type errors |
| Production Build | `npm run build` | PASS | Next.js 16 App Router build succeeded |
| Playwright E2E + A11y | `npm run test:e2e` | PASS | 3/3 passed (`e2e/accessibility.spec.ts`, `e2e/primary-flow.spec.ts`) |

---

## Verified Defects, Root Causes & Acceptance Criteria

### DEF-01 — V2 Evaluation Failure: Sparse Candidate Profile False Rejection (`SKIP` instead of `MAYBE`)
- **Severity:** P0 (Critical — AI Decision Correctness)
- **Affected Files:** `src/app/prioritize/actions.ts`, `src/lib/ai/prioritize-schema.ts`, `src/lib/ai/tools/inspect-job-posting.ts`
- **Root Cause:**
  1. `inspect-job-posting.ts` uses naive substring matching (`lowerDesc.includes(...)`) over 15 hardcoded strings, cannot separate mandatory requirements from preferred qualifications, and does not extract years-of-experience constraints or synonyms.
  2. `prioritizeJobPosting` passes raw JSON directly to `generateObject` with no intermediate evidence-state model (`MATCHED`, `CONTRADICTED`, `UNKNOWN`, `NOT_APPLICABLE`) and no deterministic policy enforcement. When candidate evidence is sparse (`skills: []`, `experienceLevel: 'Unknown'`), the LLM conflates missing information with negative evidence and outputs `Skip`.
- **Acceptance Criteria:**
  - Model every extracted job requirement with `MATCHED | CONTRADICTED | UNKNOWN | NOT_APPLICABLE` and `mandatory | preferred` importance.
  - Enforce deterministic decision policy: missing candidate information never produces `CONTRADICTED` or `SKIP`; `SKIP` requires verified, substantial contradiction (e.g., explicit seniority gap or contradicted mandatory qualification); `APPLY` requires strong verified mandatory coverage with zero contradictions; `MAYBE` handles partial/unknown evidence and emits concrete `clarificationRequests`.
  - Never invent candidate qualifications, ATS scores, or hiring probabilities.

### DEF-02 — Destructive, Assertion-Free Evaluation Runner
- **Severity:** P0 (Critical — Evaluation Integrity & Test Race Condition)
- **Affected Files:** `src/__tests__/v2-eval-runner.test.ts`, `src/lib/ai/tools/load-candidate-profile.ts`
- **Root Cause:** `v2-eval-runner.test.ts` overwrites `data/candidate-profile.json` on disk inside a loop while Vitest runs other tests (`load-candidate-profile.test.ts`) concurrently, writes untracked `docs/evals/RAW_RESULTS.json` on every `npm test` run, and makes zero `expect(...)` assertions.
- **Acceptance Criteria:**
  - Eliminate all disk mutations of `data/candidate-profile.json` during tests via immutable fixtures and injected candidate context.
  - Enforce strict assertions across all 6 original V2 cases + an expanded 40+ case versioned benchmark dataset.
  - Separate deterministic/mocked CI evaluation tests from opt-in live-provider evaluation runs, generating machine-readable reports with failure classification and regression detection.

### DEF-03 — Production Sabotage Backdoor, Missing Auth/Rate-Limit Coverage & Weak Input Guards
- **Severity:** P0 (Critical — Security)
- **Affected Files:** `src/app/api/chat/route.ts`, `src/lib/ai/ai-request-guard.ts`, `src/app/prioritize/actions.ts`, `src/lib/ai/tools/inspect-job-posting.ts`
- **Root Cause:**
  1. `/api/chat` honors client-supplied `sabotage` parameters unconditionally in production even when real provider keys are configured.
  2. `inspect-job-posting.ts` honors `[[tool-error]]` unconditionally in production.
  3. `prioritizeJobPosting` has no rate limiting, no maximum character cap, no concurrency limit, and no untrusted-input framing.
  4. `ai-request-guard.ts` does not reject client-injected `system` role messages, does not parse multi-hop `x-forwarded-for` headers safely, lacks Zod schema validation, and provides only an unbounded per-instance in-memory map with no distributed rate-limit adapter.
- **Acceptance Criteria:**
  - Block sabotage and intentional error triggers in `NODE_ENV === 'production'`.
  - Enforce strict Zod schemas, byte/character caps, role allowlists (`user`, `assistant`), concurrency guards, and shared + distributed-capable rate limiting across all API routes and server actions.
  - Frame all external/user text (CVs, job postings, LinkedIn text, RAG chunks) as untrusted data with prompt-injection detection and sensitive-data log redaction.

### DEF-04 — Vulnerable Dependencies in Lockfile
- **Severity:** P0 (High — Supply Chain Security)
- **Affected Files:** `package.json`, `package-lock.json`
- **Root Cause:** Outdated `next@16.3.2`, `zod@4.4.3`, `vitest@4.1.11`, and transitive packages (`undici`, `vite`, `sharp`, `parse5`, `cross-spawn`) flagged by `npm audit` (20 advisories).
- **Acceptance Criteria:** Upgrade dependencies cleanly, verify `npm audit` remediation, and pass full build/test suite.

### DEF-05 — No Runtime AI Provider Failover, Timeout, Backoff, or Cost/Token Telemetry
- **Severity:** P1 (High — AI Reliability & Observability)
- **Affected Files:** `src/lib/ai/career-chat-config.ts`, `src/app/api/chat/route.ts`, `src/app/prioritize/actions.ts`
- **Root Cause:** Provider selection only checks `process.env.GROQ_API_KEY` statically; transient/provider failures do not trigger bounded retries or runtime failover to Anthropic, lack timeouts, and expose no structured latency/token/cost telemetry or explicit live-vs-demo provenance.
- **Acceptance Criteria:** Centralized AI gateway with Groq primary, Anthropic secondary runtime failover, bounded exponential-backoff retries, error classification, `AbortSignal` timeouts, structured output validation, token/cost awareness, and explicit `executionMode` (`live` vs `demo`).

### DEF-06 — Hardcoded Global Candidate Profile & Missing Auth / Database / RLS Isolation
- **Severity:** P0/P1 (Critical/High — Data Isolation & Persistence)
- **Affected Files:** `data/candidate-profile.json`, `src/lib/ai/tools/load-candidate-profile.ts`
- **Root Cause:** Single static JSON file serves all requests; no Supabase Auth, PostgreSQL schema, Row Level Security (`auth.uid() = user_id`), or localStorage migration workflow exists.
- **Acceptance Criteria:** Implement Supabase Auth + PostgreSQL + `pgvector` versioned migrations and RLS policies for all 11 domain entities, protected routes/account settings, user-isolated repository layer with graceful local/demo mode when credentials are absent, and non-destructive `localStorage` job tracker migration.

### DEF-07 — Missing CV Parsing (PDF/DOCX/Text) & Evidence-Grounded RAG Pipeline
- **Severity:** P1 (High — Core AI Capability)
- **Affected Files:** Missing `src/lib/cv/*`, `src/lib/rag/*`, `/profile` resume workflow
- **Root Cause:** No resume ingestion, extraction, human-in-the-loop review, versioning, chunking, embedding, or tenant-isolated semantic retrieval exists.
- **Acceptance Criteria:** Implement PDF, DOCX, and pasted-text resume ingestion, structured extraction with user review/edit, resume version management, tenant-isolated semantic + lexical hybrid RAG (`pgvector` + local vector engine) with chunk provenance citations, and measured RAG vs structured-profile evaluation.

### DEF-08 — Placeholder Product Pages, Default Metadata & Incomplete Workspace UI
- **Severity:** P1 (High — Product Completeness & UX)
- **Affected Files:** `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`, `src/app/cover-letter/page.tsx`, `src/app/interview/page.tsx`, `src/app/linkedin/page.tsx`, `src/components/JobApplicationTracker.tsx`
- **Root Cause:** Root metadata still says `"Create Next App"`, `globals.css` overrides Geist font with `Arial`, 4 features are placeholders/`(Coming Soon)`, Job Tracker lacks editing/search/sorting/deadlines/import-export, and layout lacks a cohesive workspace dashboard, sidebar, accessible mobile drawer, and theme toggle.
- **Acceptance Criteria:** Deliver complete, tested Cover Letter Generator, Interview Simulator, LinkedIn Optimizer, Upgraded Job Tracker, Career Development module, and responsive accessible Dashboard/Sidebar/Mobile UI passing WCAG AA axe checks across mobile, tablet, and desktop widths.
