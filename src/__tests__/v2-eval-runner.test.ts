import { describe, it, expect } from 'vitest';
import { promises as fs } from 'fs';
import path from 'path';
import {
  runDeterministicEvaluationSuite,
  runLiveProviderEvaluationSuite,
} from '@/lib/evals/eval-runner';

const PROFILE_PATH = path.join(process.cwd(), 'data', 'candidate-profile.json');
const REPORT_PATH = path.join(
  process.cwd(),
  'docs',
  'evals',
  'HITAI_V3_EVAL_REPORT.json'
);

describe('HIT.AI V2 & V3 Immutable Evaluation Suite (Phase 8)', () => {
  it('enforces all 6 original V2 cases (6/6) and expanded 45-case benchmark without mutating candidate-profile.json', async () => {
    const profileBefore = await fs.readFile(PROFILE_PATH, 'utf-8');

    const writeReportPath =
      process.env.HITAI_WRITE_EVAL_REPORT === '1' ? REPORT_PATH : undefined;

    const report = await runDeterministicEvaluationSuite({ writeReportPath });

    const profileAfter = await fs.readFile(PROFILE_PATH, 'utf-8');
    expect(profileAfter).toBe(profileBefore);

    // Dataset size & splits
    expect(report.totalCases).toBeGreaterThanOrEqual(45);
    expect(report.splits.core.total).toBe(6);
    expect(report.splits.held_out.total).toBeGreaterThanOrEqual(15);

    // All 6 original V2 cases must pass 6/6 (including V2-03 incomplete candidate info -> Maybe)
    const v2Case3 = report.caseResults.find((c) => c.id === 'V2-03');
    expect(v2Case3).toBeDefined();
    expect(v2Case3?.actualRecommendation).toBe('Maybe');
    expect(v2Case3?.passed).toBe(true);
    expect(report.splits.core.passed).toBe(6);

    // Overall benchmark metrics
    expect(report.metrics.decisionAccuracy).toBe(1);
    expect(report.metrics.falseRejectionRate).toBe(0);
    expect(report.metrics.evidenceFaithfulness).toBe(1);
    expect(report.metrics.structuredOutputValidity).toBe(1);
    expect(report.metrics.technicalFailureRate).toBe(0);
    expect(report.regressionDetected).toBe(false);
  });

  it.skipIf(process.env.HITAI_RUN_LIVE_EVALS !== '1')(
    'executes opt-in live-provider evaluation suite when HITAI_RUN_LIVE_EVALS=1',
    async () => {
      const liveReportPath = path.join(
        process.cwd(),
        'docs',
        'evals',
        'HITAI_V3_LIVE_EVAL_REPORT.json'
      );
      const report = await runLiveProviderEvaluationSuite({
        writeReportPath: liveReportPath,
      });
      expect(report.splits.core.passed).toBe(6);
      expect(report.metrics.falseRejectionRate).toBe(0);
    },
    120000
  );
});
