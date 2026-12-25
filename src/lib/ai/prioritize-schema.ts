import { z } from 'zod';

export const requirementStateSchema = z.enum([
  'MATCHED',
  'CONTRADICTED',
  'UNKNOWN',
  'NOT_APPLICABLE',
]);

export type RequirementState = z.infer<typeof requirementStateSchema>;

export const requirementImportanceSchema = z.enum(['mandatory', 'preferred']);

export type RequirementImportance = z.infer<typeof requirementImportanceSchema>;

export const requirementCategorySchema = z.enum([
  'technology',
  'seniority',
  'experience_years',
  'work_mode',
  'meta',
]);

export const requirementEvaluationSchema = z.object({
  requirement: z.string(),
  category: requirementCategorySchema,
  importance: requirementImportanceSchema,
  state: requirementStateSchema,
  evidence: z.string(),
});

export type RequirementEvaluation = z.infer<typeof requirementEvaluationSchema>;

export const prioritizationResultSchema = z.object({
  recommendation: z.enum(['Apply', 'Maybe', 'Skip']),
  reason: z.string(),
  confirmedMatches: z.array(z.string()),
  supportingEvidence: z.array(z.string()).optional(),
  explicitMismatches: z.array(z.string()).optional(),
  unknownRequirements: z.array(z.string()).optional(),
  clarificationRequests: z.array(z.string()).optional(),
  gapsOrUnknowns: z.array(z.string()),
  nextActions: z.array(z.string()).max(3),
  requirementEvaluations: z.array(requirementEvaluationSchema).optional(),
  decisionSource: z
    .enum(['deterministic-policy', 'ai-assisted-policy', 'demo-deterministic'])
    .optional(),
  isDemo: z.boolean().optional(),
  provider: z.string().optional(),
});

export type PrioritizationResult = z.infer<typeof prioritizationResultSchema>;

/**
 * Schema passed directly to LLM structured generation (`generateObject`)
 * so providers with strict JSON Schema subset rules receive clean required fields.
 */
export const llmPrioritizationOutputSchema = z.object({
  recommendation: z.enum(['Apply', 'Maybe', 'Skip']),
  reason: z.string(),
  confirmedMatches: z.array(z.string()),
  supportingEvidence: z.array(z.string()).optional(),
  explicitMismatches: z.array(z.string()).optional(),
  unknownRequirements: z.array(z.string()).optional(),
  clarificationRequests: z.array(z.string()).optional(),
  gapsOrUnknowns: z.array(z.string()),
  nextActions: z.array(z.string()).max(3),
});
