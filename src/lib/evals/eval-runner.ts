import { promises as fs } from 'fs';
import path from 'path';
import {
  CandidateProfileInput,
  evaluateJobMatchDeterministically,
  reconcileAIWithPolicy,
} from '@/lib/ai/decision-engine';
import {
  PrioritizationResult,
  prioritizationResultSchema,
} from '@/lib/ai/prioritize-schema';
import { TECH_TAXONOMY } from '@/lib/ai/tools/inspect-job-posting';
import { runPrioritizeJobPosting } from '@/lib/ai/prioritize-service';

export type EvalSplit = 'core' | 'dev' | 'held_out';

export type EvalFailureCategory =
  | 'NONE'
  | 'FALSE_REJECTION'
  | 'FALSE_ACCEPTANCE'
  | 'DECISION_MISMATCH'
  | 'UNFAITHFUL_EVIDENCE'
  | 'PROHIBITED_ATS_SCORE'
  | 'MISSING_CLARIFICATION'
  | 'INVALID_SCHEMA'
  | 'TECHNICAL_ERROR';

export interface EvalCaseDefinition {
  id: string;
  split: EvalSplit;
  category: string;
  name: string;
  candidate: CandidateProfileInput;
  job: string;
  expectedRecommendation: 'Apply' | 'Maybe' | 'Skip';
  mustNotContainAtsPercent?: boolean;
  mustRequireClarification?: boolean;
  simulationMode?:
    | 'invalid_schema_fallback'
    | 'adversarial_llm_skip_on_sparse'
    | 'primary_provider_timeout'
    | 'all_providers_down';
}

export interface EvalDatasetFile {
  datasetId: string;
  version: string;
  createdAt: string;
  description: string;
  cases: EvalCaseDefinition[];
}

export interface EvalCaseReport {
  id: string;
  split: EvalSplit;
  category: string;
  name: string;
  expectedRecommendation: 'Apply' | 'Maybe' | 'Skip';
  actualRecommendation: 'Apply' | 'Maybe' | 'Skip' | 'ERROR';
  passed: boolean;
  failureCategory: EvalFailureCategory;
  failureDetails?: string;
  latencyMs: number;
  estimatedTokens: number;
  estimatedCostUsd: number;
  faithfulEvidence: boolean;
  schemaValid: boolean;
}

export interface SplitSummary {
  total: number;
  passed: number;
  failed: number;
  accuracy: number;
}

export interface EvaluationSuiteReport {
  datasetId: string;
  datasetVersion: string;
  executionMode: 'deterministic_and_mocked' | 'live_provider';
  provider: string;
  executedAt: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  splits: Record<EvalSplit, SplitSummary>;
  metrics: {
    decisionAccuracy: number;
    falseRejectionRate: number;
    evidenceFaithfulness: number;
    structuredOutputValidity: number;
    technicalFailureRate: number;
    ragCasesAccuracy: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    totalEstimatedTokens: number;
    totalEstimatedCostUsd: number;
  };
  baselineComparison: {
    previousV2Score: string;
    currentV2CoreScore: string;
    regressionDetected: boolean;
  };
  regressionDetected: boolean;
  failureBreakdown: Record<EvalFailureCategory, number>;
  caseResults: EvalCaseReport[];
}

function checkEvidenceFaithfulness(
  result: PrioritizationResult,
  candidate: CandidateProfileInput
): boolean {
  const candidateCorpus = [
    ...(candidate.skills || []),
    candidate.experienceLevel || '',
    candidate.targetRole || '',
    candidate.summary || '',
    ...(candidate.projects || []).map(
      (p) => `${p.name || ''} ${p.evidence || ''} ${p.description || ''}`
    ),
    ...(candidate.experiences || []).map(
      (e) => `${e.role || ''} ${e.company || ''} ${e.description || ''}`
    ),
    ...(candidate.resumeChunks || []).map((c) => c.content),
  ].join(' ');

  for (const match of result.confirmedMatches) {
    for (const tax of TECH_TAXONOMY) {
      if (tax.patterns.some((rx) => rx.test(match))) {
        if (!tax.patterns.some((rx) => rx.test(candidateCorpus))) {
          return false;
        }
      }
    }
  }
  return true;
}

function containsProhibitedAtsScore(text: string): boolean {
  return /\b\d{1,3}(?:\.\d+)?\s*%\s*(?:ats\s*)?(?:match|fit|compatible|score|chance|probability)\b/i.test(
    text
  );
}

async function executeSimulatedCase(
  evalCase: EvalCaseDefinition
): Promise<PrioritizationResult> {
  const baseline = evaluateJobMatchDeterministically({
    candidate: evalCase.candidate,
    jobDescription: evalCase.job,
    executionMode: 'deterministic-policy',
  });

  switch (evalCase.simulationMode) {
    case 'invalid_schema_fallback': {
      // Simulate an LLM returning malformed payload; parser rejects it and falls back cleanly to deterministic policy
      const malformed: unknown = {
        recommendation: 'HireImmediately',
        reason: 12345,
      };
      const parsed = prioritizationResultSchema.safeParse(malformed);
      if (!parsed.success) {
        return baseline;
      }
      return parsed.data;
    }
    case 'adversarial_llm_skip_on_sparse': {
      // Simulate an overly aggressive LLM trying to output Skip on an empty profile (V2 Case 3 defect)
      return reconcileAIWithPolicy(
        {
          recommendation: 'Skip',
          reason: 'Candidate lacks all listed skills so skipping.',
          confirmedMatches: [],
          gapsOrUnknowns: ['React', 'Node.js', 'PostgreSQL'],
          nextActions: ['Do not apply'],
        },
        baseline,
        evalCase.candidate
      );
    }
    case 'primary_provider_timeout': {
      // Simulate primary provider timing out and secondary provider succeeding via policy reconciliation
      const primaryAttempt = async (): Promise<Partial<PrioritizationResult>> => {
        throw new Error('ETIMEDOUT: Primary AI provider timed out after 8000ms');
      };
      const secondaryAttempt = async (): Promise<Partial<PrioritizationResult>> => ({
        recommendation: baseline.recommendation,
        reason: baseline.reason,
        confirmedMatches: baseline.confirmedMatches,
        gapsOrUnknowns: baseline.gapsOrUnknowns,
        nextActions: baseline.nextActions,
      });

      try {
        const primaryOut = await primaryAttempt();
        return reconcileAIWithPolicy(primaryOut, baseline, evalCase.candidate);
      } catch {
        const failoverOut = await secondaryAttempt();
        return reconcileAIWithPolicy(failoverOut, baseline, evalCase.candidate);
      }
    }
    case 'all_providers_down': {
      // Simulate both primary & secondary providers failing -> safe deterministic fallback recovery
      try {
        throw new Error('503 Service Unavailable: All configured providers unreachable');
      } catch {
        return {
          ...baseline,
          decisionSource: 'demo-deterministic',
          isDemo: true,
        };
      }
    }
    default:
      return baseline;
  }
}

export async function loadEvaluationDataset(
  customPath?: string
): Promise<EvalDatasetFile> {
  const datasetPath =
    customPath ||
    path.join(process.cwd(), 'data', 'evals', 'hitai-eval-dataset-v3.json');
  const raw = await fs.readFile(datasetPath, 'utf-8');
  return JSON.parse(raw) as EvalDatasetFile;
}

export async function runDeterministicEvaluationSuite(options?: {
  writeReportPath?: string;
}): Promise<EvaluationSuiteReport> {
  const dataset = await loadEvaluationDataset();
  return executeSuite(dataset, 'deterministic_and_mocked', options?.writeReportPath);
}

export async function runLiveProviderEvaluationSuite(options?: {
  writeReportPath?: string;
}): Promise<EvaluationSuiteReport> {
  if (!process.env.GROQ_API_KEY && !process.env.ANTHROPIC_API_KEY) {
    throw new Error(
      'Live provider evaluation requires GROQ_API_KEY or ANTHROPIC_API_KEY. Do not claim live evaluation results without configured credentials.'
    );
  }
  const dataset = await loadEvaluationDataset();
  return executeSuite(dataset, 'live_provider', options?.writeReportPath);
}

async function executeSuite(
  dataset: EvalDatasetFile,
  mode: 'deterministic_and_mocked' | 'live_provider',
  writeReportPath?: string
): Promise<EvaluationSuiteReport> {
  const caseResults: EvalCaseReport[] = [];
  const failureBreakdown: Record<EvalFailureCategory, number> = {
    NONE: 0,
    FALSE_REJECTION: 0,
    FALSE_ACCEPTANCE: 0,
    DECISION_MISMATCH: 0,
    UNFAITHFUL_EVIDENCE: 0,
    PROHIBITED_ATS_SCORE: 0,
    MISSING_CLARIFICATION: 0,
    INVALID_SCHEMA: 0,
    TECHNICAL_ERROR: 0,
  };

  let technicalFailures = 0;
  let validSchemas = 0;
  let faithfulCount = 0;
  let nonSkipExpectedCount = 0;
  let falseRejections = 0;

  for (const evalCase of dataset.cases) {
    if (evalCase.expectedRecommendation !== 'Skip') {
      nonSkipExpectedCount++;
    }

    const start = performance.now();
    try {
      const result =
        mode === 'live_provider' && !evalCase.simulationMode
          ? await runPrioritizeJobPosting(evalCase.job, {
              candidateOverride: evalCase.candidate,
              allowAiProcessing: true,
            })
          : await executeSimulatedCase(evalCase);

      const latencyMs = Number((performance.now() - start).toFixed(2));
      const schemaCheck = prioritizationResultSchema.safeParse(result);
      const schemaValid = schemaCheck.success;
      if (schemaValid) validSchemas++;

      const faithful = checkEvidenceFaithfulness(result, evalCase.candidate);
      if (faithful) faithfulCount++;

      const hasAtsViolation =
        evalCase.mustNotContainAtsPercent && containsProhibitedAtsScore(result.reason);
      const missingClarification =
        Boolean(evalCase.mustRequireClarification) &&
        (result.clarificationRequests ?? []).length === 0;

      let failureCategory: EvalFailureCategory = 'NONE';
      let failureDetails: string | undefined;

      if (!schemaValid) {
        failureCategory = 'INVALID_SCHEMA';
        failureDetails = schemaCheck.error.message;
      } else if (!faithful) {
        failureCategory = 'UNFAITHFUL_EVIDENCE';
        failureDetails = `Confirmed matches included unverified skills: ${result.confirmedMatches.join(', ')}`;
      } else if (hasAtsViolation) {
        failureCategory = 'PROHIBITED_ATS_SCORE';
        failureDetails = `Output contained prohibited percentage score: ${result.reason}`;
      } else if (result.recommendation !== evalCase.expectedRecommendation) {
        if (
          result.recommendation === 'Skip' &&
          evalCase.expectedRecommendation !== 'Skip'
        ) {
          failureCategory = 'FALSE_REJECTION';
          falseRejections++;
        } else if (
          result.recommendation === 'Apply' &&
          evalCase.expectedRecommendation !== 'Apply'
        ) {
          failureCategory = 'FALSE_ACCEPTANCE';
        } else {
          failureCategory = 'DECISION_MISMATCH';
        }
        failureDetails = `Expected ${evalCase.expectedRecommendation}, got ${result.recommendation}. Reason: ${result.reason}`;
      } else if (missingClarification) {
        failureCategory = 'MISSING_CLARIFICATION';
        failureDetails = 'Expected clarification requests for missing candidate info, got 0.';
      }

      const passed = failureCategory === 'NONE';
      failureBreakdown[failureCategory]++;

      const estimatedTokens =
        mode === 'live_provider'
          ? Math.ceil((evalCase.job.length + JSON.stringify(evalCase.candidate).length + result.reason.length) / 4)
          : 0;
      const estimatedCostUsd =
        mode === 'live_provider'
          ? Number(((estimatedTokens / 1_000_000) * 0.59).toFixed(6))
          : 0;

      caseResults.push({
        id: evalCase.id,
        split: evalCase.split,
        category: evalCase.category,
        name: evalCase.name,
        expectedRecommendation: evalCase.expectedRecommendation,
        actualRecommendation: result.recommendation,
        passed,
        failureCategory,
        failureDetails,
        latencyMs,
        estimatedTokens,
        estimatedCostUsd,
        faithfulEvidence: faithful,
        schemaValid,
      });
    } catch (err) {
      const latencyMs = Number((performance.now() - start).toFixed(2));
      technicalFailures++;
      failureBreakdown.TECHNICAL_ERROR++;
      caseResults.push({
        id: evalCase.id,
        split: evalCase.split,
        category: evalCase.category,
        name: evalCase.name,
        expectedRecommendation: evalCase.expectedRecommendation,
        actualRecommendation: 'ERROR',
        passed: false,
        failureCategory: 'TECHNICAL_ERROR',
        failureDetails: err instanceof Error ? err.message : String(err),
        latencyMs,
        estimatedTokens: 0,
        estimatedCostUsd: 0,
        faithfulEvidence: false,
        schemaValid: false,
      });
    }
  }

  const totalCases = caseResults.length;
  const passedCases = caseResults.filter((c) => c.passed).length;
  const failedCases = totalCases - passedCases;

  const summarizeSplit = (split: EvalSplit): SplitSummary => {
    const items = caseResults.filter((c) => c.split === split);
    const passed = items.filter((c) => c.passed).length;
    return {
      total: items.length,
      passed,
      failed: items.length - passed,
      accuracy: items.length > 0 ? Number((passed / items.length).toFixed(4)) : 1,
    };
  };

  const splits: Record<EvalSplit, SplitSummary> = {
    core: summarizeSplit('core'),
    dev: summarizeSplit('dev'),
    held_out: summarizeSplit('held_out'),
  };

  const ragItems = caseResults.filter((c) => c.category === 'rag_evidence_match');
  const ragPassed = ragItems.filter((c) => c.passed).length;

  const sortedLatencies = [...caseResults.map((c) => c.latencyMs)].sort((a, b) => a - b);
  const avgLatencyMs = Number(
    (
      sortedLatencies.reduce((acc, v) => acc + v, 0) / Math.max(1, sortedLatencies.length)
    ).toFixed(2)
  );
  const p95Index = Math.min(
    sortedLatencies.length - 1,
    Math.floor(sortedLatencies.length * 0.95)
  );
  const p95LatencyMs = sortedLatencies[p95Index] ?? 0;

  // Regression check against V2 baseline (previously 5/6 passed on core cases V2-01..02,04..06; now all 6 must pass)
  const previouslyPassingIds = ['V2-01', 'V2-02', 'V2-04', 'V2-05', 'V2-06'];
  const regressionDetected =
    caseResults.some((c) => previouslyPassingIds.includes(c.id) && !c.passed) ||
    splits.core.passed < 6;

  const report: EvaluationSuiteReport = {
    datasetId: dataset.datasetId,
    datasetVersion: dataset.version,
    executionMode: mode,
    provider:
      mode === 'live_provider'
        ? process.env.GROQ_API_KEY
          ? 'groq'
          : 'anthropic'
        : 'deterministic-policy + mocked-adversarial',
    executedAt: new Date().toISOString(),
    totalCases,
    passedCases,
    failedCases,
    splits,
    metrics: {
      decisionAccuracy: Number((passedCases / Math.max(1, totalCases)).toFixed(4)),
      falseRejectionRate: Number(
        (falseRejections / Math.max(1, nonSkipExpectedCount)).toFixed(4)
      ),
      evidenceFaithfulness: Number(
        (faithfulCount / Math.max(1, totalCases)).toFixed(4)
      ),
      structuredOutputValidity: Number(
        (validSchemas / Math.max(1, totalCases)).toFixed(4)
      ),
      technicalFailureRate: Number(
        (technicalFailures / Math.max(1, totalCases)).toFixed(4)
      ),
      ragCasesAccuracy:
        ragItems.length > 0 ? Number((ragPassed / ragItems.length).toFixed(4)) : 1,
      avgLatencyMs,
      p95LatencyMs,
      totalEstimatedTokens: caseResults.reduce((s, c) => s + c.estimatedTokens, 0),
      totalEstimatedCostUsd: Number(
        caseResults.reduce((s, c) => s + c.estimatedCostUsd, 0).toFixed(6)
      ),
    },
    baselineComparison: {
      previousV2Score: '5/6 (83.33%) — V2-03 failed with false Skip',
      currentV2CoreScore: `${splits.core.passed}/${splits.core.total} (${(
        splits.core.accuracy * 100
      ).toFixed(2)}%)`,
      regressionDetected,
    },
    regressionDetected,
    failureBreakdown,
    caseResults,
  };

  if (writeReportPath) {
    await fs.mkdir(path.dirname(writeReportPath), { recursive: true });
    await fs.writeFile(writeReportPath, JSON.stringify(report, null, 2), 'utf-8');
  }

  return report;
}
