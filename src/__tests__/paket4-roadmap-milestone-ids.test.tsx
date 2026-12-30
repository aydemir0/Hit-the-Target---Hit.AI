import React from 'react';
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { buildCareerDevelopmentPlan } from '@/lib/features/career-features';
import CareerDevelopmentPage from '@/app/career/page';

describe('Paket 4.3 — Track & Skill Scoped Roadmap Milestone IDs', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  test('1. buildCareerDevelopmentPlan derives milestone IDs from track and skill so different tracks and shifted skill lists never collide', () => {
    const baseCandidate = {
      fullName: 'Mert Yilmaz',
      targetRole: 'Software Engineer',
      experienceLevel: 'Junior' as const,
      yearsOfExperience: 1,
      skills: ['TypeScript', 'React'],
      projects: [],
      isDemoFixture: false,
    };

    const fullstackPlan = buildCareerDevelopmentPlan({
      candidate: baseCandidate,
      targetTrackId: 'fullstack-engineer',
    });
    const cloudPlan = buildCareerDevelopmentPlan({
      candidate: baseCandidate,
      targetTrackId: 'cloud-devops-engineer',
    });

    const fullstackIds = fullstackPlan.roadmapPhases.flatMap((p) =>
      p.milestones.map((m) => m.id)
    );
    const cloudIds = cloudPlan.roadmapPhases.flatMap((p) =>
      p.milestones.map((m) => m.id)
    );

    // Must not use generic position-only IDs like m-p1-0
    expect(fullstackIds).not.toContain('m-p1-0');
    expect(cloudIds).not.toContain('m-p1-0');

    // Every ID encodes the track ID and normalized skill target
    for (const phase of fullstackPlan.roadmapPhases) {
      for (const ms of phase.milestones) {
        expect(ms.id).toContain('fullstack-engineer');
      }
    }
    for (const phase of cloudPlan.roadmapPhases) {
      for (const ms of phase.milestones) {
        expect(ms.id).toContain('cloud-devops-engineer');
      }
    }

    // Zero ID collision across distinct career tracks
    const overlap = fullstackIds.filter((id) => cloudIds.includes(id));
    expect(overlap).toEqual([]);

    // Learning the first missing skill ('Next.js') shifts Node.js from index 1 to index 0 in Phase 1,
    // yet Node.js keeps its exact same deterministic milestone ID on fullstack-engineer
    const nodeMilestoneBefore = fullstackPlan.roadmapPhases[0]!.milestones.find(
      (m) => m.skillTarget === 'Node.js'
    );
    expect(nodeMilestoneBefore).toBeDefined();

    const updatedPlanAfterLearningNext = buildCareerDevelopmentPlan({
      candidate: {
        ...baseCandidate,
        skills: ['TypeScript', 'React', 'Next.js'],
      },
      targetTrackId: 'fullstack-engineer',
    });
    const nodeMilestoneAfter =
      updatedPlanAfterLearningNext.roadmapPhases[0]!.milestones.find(
        (m) => m.skillTarget === 'Node.js'
      );
    expect(nodeMilestoneAfter?.id).toBe(nodeMilestoneBefore?.id);
  });

  test('2. Completing a roadmap milestone on Full-Stack track does not mark milestones completed on Cloud & Platform track', () => {
    window.localStorage.setItem(
      'hitai_tenant_usr_default_workspace_v2',
      JSON.stringify({
        profile: {
          fullName: 'Mert Yilmaz',
          targetRole: 'Software Engineer',
          experienceLevel: 'Junior',
          yearsOfExperience: 1,
          skills: ['TypeScript', 'React'],
          projects: [],
          isDemoFixture: false,
        },
        resumes: [],
        applications: [],
        analyses: [],
        interviewHistory: [],
        completedMilestones: [],
        legacyMigrated: true,
      })
    );

    render(<CareerDevelopmentPage />);

    const checkboxesOnFullstack = screen.getAllByRole('checkbox');
    expect(checkboxesOnFullstack.length).toBeGreaterThan(0);
    expect(checkboxesOnFullstack[0]).not.toBeChecked();

    // Complete first milestone on Full-Stack Software Engineer track
    fireEvent.click(checkboxesOnFullstack[0]!);
    expect(checkboxesOnFullstack[0]).toBeChecked();
    expect(
      screen.getByText(/1 \/ \d+ Milestones Completed/i)
    ).toBeInTheDocument();

    // Switch to Cloud & Platform Engineer track
    fireEvent.change(screen.getByLabelText(/Target Engineering Track/i), {
      target: { value: 'cloud-devops-engineer' },
    });

    // Zero milestones should appear completed on Cloud & Platform Engineer track
    expect(
      screen.getByText(/0 \/ \d+ Milestones Completed/i)
    ).toBeInTheDocument();
    for (const cb of screen.getAllByRole('checkbox')) {
      expect(cb).not.toBeChecked();
    }

    // Switching back to Full-Stack preserves the completed milestone
    fireEvent.change(screen.getByLabelText(/Target Engineering Track/i), {
      target: { value: 'fullstack-engineer' },
    });
    expect(
      screen.getByText(/1 \/ \d+ Milestones Completed/i)
    ).toBeInTheDocument();
  });
});
