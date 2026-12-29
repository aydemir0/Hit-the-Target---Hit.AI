import { describe, expect, test } from 'vitest';
import {
  evaluateJobMatchDeterministically,
  type CandidateProfileInput,
} from '@/lib/ai/decision-engine';

describe('Paket 3.1 — Total Experience Priority Over Single Internship / Ambiguous Month Mentions', () => {
  test('Senior candidate with empty yearsOfExperience and "8 years of experience. Started with a 3 months internship." does NOT get Skip on a 5+ years job', () => {
    const seniorCandidate: CandidateProfileInput = {
      experienceLevel: 'Senior',
      skills: ['TypeScript', 'Node.js', 'PostgreSQL', 'Docker'],
      summary: '8 years of experience. Started with a 3 months internship.',
      projects: [
        {
          name: 'Distributed Billing API',
          evidence:
            'Architected Node.js, TypeScript, PostgreSQL, and Docker services.',
        },
      ],
    };

    const result = evaluateJobMatchDeterministically({
      candidate: seniorCandidate,
      jobDescription:
        'Senior Backend Engineer. Requires 5+ years of experience with TypeScript, Node.js, PostgreSQL, and Docker.',
    });

    expect(result.recommendation).not.toBe('Skip');
    expect(result.recommendation).toBe('Apply');
    expect(result.explicitMismatches).toEqual([]);
  });

  test('Candidate with Unknown experienceLevel and "3 months internship. Now has 8 years of experience." prioritizes total experience over earlier internship mention', () => {
    const candidate: CandidateProfileInput = {
      experienceLevel: 'Unknown',
      skills: ['TypeScript', 'React'],
      summary:
        'Started with a 3 months internship in college. Over 8 years of experience building web applications with TypeScript and React.',
    };

    const result = evaluateJobMatchDeterministically({
      candidate,
      jobDescription:
        'Senior Frontend Engineer. Minimum 5+ years of experience, technical leadership, TypeScript and React.',
    });

    expect(result.recommendation).not.toBe('Skip');
    const seniorityEval = result.requirementEvaluations.find(
      (r) => r.category === 'seniority'
    );
    expect(seniorityEval?.state).toBe('MATCHED');
  });

  test('Single internship duration alone without total experience statement returns UNKNOWN seniority (Maybe), never Skip', () => {
    const ambiguousCandidate: CandidateProfileInput = {
      experienceLevel: 'Unknown',
      skills: ['TypeScript', 'React'],
      summary: 'Completed a 3 months internship working on TypeScript and React.',
    };

    const result = evaluateJobMatchDeterministically({
      candidate: ambiguousCandidate,
      jobDescription:
        'Senior Frontend Engineer. Requires 5+ years of experience with TypeScript and React.',
    });

    const seniorityEval = result.requirementEvaluations.find(
      (r) => r.category === 'seniority'
    );
    expect(seniorityEval?.state).toBe('UNKNOWN');
    expect(result.recommendation).toBe('Maybe');
  });
});

import { extractMatchingTechnologies } from '@/lib/ai/tools/inspect-job-posting';
import { extractStructuredProfileFromText } from '@/lib/cv/profile-extractor';

describe('Paket 3.2 — Everyday English Words Must Not Be Misclassified as Technologies', () => {
  test('"rest of the team", "react quickly", and "express interest" produce zero technologies', () => {
    expect(
      extractMatchingTechnologies('Collaborate with the rest of the team.', {
        includeExtended: true,
      })
    ).toEqual([]);

    expect(
      extractMatchingTechnologies(
        'Able to react quickly to warehouse incidents.',
        { includeExtended: true }
      )
    ).toEqual([]);

    expect(
      extractMatchingTechnologies(
        'Candidates may express interest in shift leadership.',
        { includeExtended: true }
      )
    ).toEqual([]);
  });

  test('Warehouse supervisor CV with capitalized bullet verbs and everyday "go" phrases does NOT extract React, REST, Express, or Go', () => {
    const warehouseCv = `
      Mehmet Yılmaz
      Warehouse Supervisor

      Summary
      5 years of experience helping logistics operations go smoothly. Ready to go, reliable shift lead.

      Experience
      - React quickly to inventory shortages and delivery delays.
      - Coordinate daily shipments with the rest of the team.
      - Express interest in workplace safety and express delivery scheduling.
    `;

    const extracted = extractStructuredProfileFromText(warehouseCv);
    expect(extracted.profile.skills).not.toContain('React');
    expect(extracted.profile.skills).not.toContain('REST');
    expect(extracted.profile.skills).not.toContain('Express');
    expect(extracted.profile.skills).not.toContain('Go');
    expect(extracted.profile.skills).toEqual([]);
  });

  test('"React, TypeScript, REST APIs" and real Express / Go engineering contexts continue to be recognized', () => {
    expect(
      extractMatchingTechnologies('React, TypeScript, REST APIs', {
        includeExtended: true,
      })
    ).toEqual(expect.arrayContaining(['React', 'TypeScript', 'REST']));

    expect(
      extractMatchingTechnologies(
        'Backend stack: Node.js, Express, Go, and RESTful services (React.js frontend).',
        { includeExtended: true }
      )
    ).toEqual(
      expect.arrayContaining(['Node.js', 'Express', 'Go', 'REST', 'React'])
    );
  });
});
