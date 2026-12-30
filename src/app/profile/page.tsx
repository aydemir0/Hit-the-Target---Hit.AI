'use client';

import React, { useState } from 'react';
import { useWorkspaceStore } from '@/lib/storage/use-workspace-store';
import type { CandidateProfileInput } from '@/lib/ai/decision-engine';
import {
  CANDIDATE_PROFILE_LIMITS,
  candidateProfileInputSchema,
  formatCandidateProfileValidationError,
} from '@/lib/ai/candidate-input-schema';
import { MAX_RESUME_FILE_BYTES } from '@/lib/cv/constants';
import type { ResumeSourceType } from '@/types';

interface EditableExperienceRow {
  role: string;
  company: string;
  duration: string;
  description: string;
}

interface EditableProjectRow {
  name: string;
  evidence: string;
  description?: string;
  technologies?: string[];
}

interface EditableEducationRow {
  degree: string;
  institution: string;
  year: string;
}

interface ProfileFormValues {
  fullName: string;
  targetRole: string;
  experienceLevel: string;
  yearsOfExperience: string;
  summary: string;
  skillsInput: string;
  experiences: EditableExperienceRow[];
  projects: EditableProjectRow[];
  education: EditableEducationRow[];
  excludedSkills?: string[];
  constraints?: string[];
  workModePreference?: CandidateProfileInput['workModePreference'];
}

function buildProfileFormValues(
  prof: CandidateProfileInput | null
): ProfileFormValues {
  if (!prof) {
    return {
      fullName: '',
      targetRole: '',
      experienceLevel: 'Unknown',
      yearsOfExperience: '',
      summary: '',
      skillsInput: '',
      experiences: [],
      projects: [{ name: '', evidence: '' }],
      education: [],
    };
  }

  const mappedExperiences: EditableExperienceRow[] = Array.isArray(prof.experiences)
    ? prof.experiences.map((exp) => ({
        role: typeof exp?.role === 'string' ? exp.role : '',
        company: typeof exp?.company === 'string' ? exp.company : '',
        duration: typeof exp?.duration === 'string' ? exp.duration : '',
        description: typeof exp?.description === 'string' ? exp.description : '',
      }))
    : [];

  const mappedProjects: EditableProjectRow[] =
    Array.isArray(prof.projects) && prof.projects.length > 0
      ? prof.projects.map((proj) => ({
          name: typeof proj?.name === 'string' ? proj.name : '',
          evidence: typeof proj?.evidence === 'string' ? proj.evidence : '',
          description:
            typeof proj?.description === 'string' ? proj.description : undefined,
          technologies: Array.isArray(proj?.technologies)
            ? proj.technologies.map(String)
            : undefined,
        }))
      : [{ name: '', evidence: '' }];

  const mappedEducation: EditableEducationRow[] = Array.isArray(prof.education)
    ? prof.education.map((edu) => ({
        degree: typeof edu?.degree === 'string' ? edu.degree : '',
        institution: typeof edu?.institution === 'string' ? edu.institution : '',
        year: typeof edu?.year === 'string' ? edu.year : '',
      }))
    : [];

  return {
    fullName: typeof prof.fullName === 'string' ? prof.fullName : '',
    targetRole: typeof prof.targetRole === 'string' ? prof.targetRole : '',
    experienceLevel:
      typeof prof.experienceLevel === 'string' && prof.experienceLevel
        ? prof.experienceLevel
        : 'Unknown',
    yearsOfExperience:
      typeof prof.yearsOfExperience === 'number' &&
      Number.isFinite(prof.yearsOfExperience)
        ? String(prof.yearsOfExperience)
        : '',
    summary: typeof prof.summary === 'string' ? prof.summary : '',
    skillsInput: Array.isArray(prof.skills)
      ? prof.skills.map(String).join(', ')
      : '',
    experiences: mappedExperiences,
    projects: mappedProjects,
    education: mappedEducation,
    excludedSkills: Array.isArray(prof.excludedSkills)
      ? prof.excludedSkills.map(String)
      : undefined,
    constraints: Array.isArray(prof.constraints)
      ? prof.constraints.map(String)
      : undefined,
    workModePreference: prof.workModePreference,
  };
}

export default function ProfileIntelligencePage() {
  const {
    account,
    customProfile,
    rawCustomProfile,
    profileNormalizationWarnings,
    isUsingDemoFixture,
    resumes,
    activeResume,
    saveCandidateProfile,
    addResumeVersion,
    activateResumeVersion,
    retrieveRagEvidence,
  } = useWorkspaceStore();

  const [pastedCvText, setPastedCvText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Human-in-the-loop review & edit state
  const [pendingRawText, setPendingRawText] = useState<string>('');
  const [pendingSourceType, setPendingSourceType] =
    useState<ResumeSourceType>('text');
  const [pendingFileName, setPendingFileName] = useState<string | undefined>();
  const [versionLabel, setVersionLabel] = useState('');

  // Populate editor from unshortened `rawCustomProfile` so users never silently lose saved characters
  const currentProfileKey = JSON.stringify(rawCustomProfile ?? null);
  const [draft, setDraft] = useState<{
    accountId: string;
    profileKey: string;
    dirty: boolean;
    values: ProfileFormValues;
  } | null>(null);

  const formValues =
    draft &&
    draft.accountId === account.userId &&
    (draft.dirty || draft.profileKey === currentProfileKey)
      ? draft.values
      : buildProfileFormValues(rawCustomProfile);

  const {
    fullName,
    targetRole,
    experienceLevel,
    yearsOfExperience,
    summary,
    skillsInput,
    experiences,
    projects,
    education,
  } = formValues;

  const updateField = <K extends keyof ProfileFormValues>(
    field: K,
    value: ProfileFormValues[K]
  ) => {
    setDraft({
      accountId: account.userId,
      profileKey: currentProfileKey,
      dirty: true,
      values: {
        ...formValues,
        [field]: value,
      },
    });
  };

  const updateExperienceRow = (
    index: number,
    patch: Partial<EditableExperienceRow>
  ) => {
    const next = experiences.map((row, idx) =>
      idx === index ? { ...row, ...patch } : row
    );
    updateField('experiences', next);
  };

  const addExperienceRow = () => {
    if (experiences.length >= CANDIDATE_PROFILE_LIMITS.experiencesMaxItems) return;
    updateField('experiences', [
      ...experiences,
      { role: '', company: '', duration: '', description: '' },
    ]);
  };

  const removeExperienceRow = (index: number) => {
    updateField(
      'experiences',
      experiences.filter((_, idx) => idx !== index)
    );
  };

  const updateProjectRow = (
    index: number,
    patch: Partial<EditableProjectRow>
  ) => {
    const next = projects.map((row, idx) =>
      idx === index ? { ...row, ...patch } : row
    );
    updateField('projects', next);
  };

  const addProjectRow = () => {
    if (projects.length >= CANDIDATE_PROFILE_LIMITS.projectsMaxItems) return;
    updateField('projects', [...projects, { name: '', evidence: '' }]);
  };

  const removeProjectRow = (index: number) => {
    const remaining = projects.filter((_, idx) => idx !== index);
    updateField(
      'projects',
      remaining.length > 0 ? remaining : [{ name: '', evidence: '' }]
    );
  };

  const updateEducationRow = (
    index: number,
    patch: Partial<EditableEducationRow>
  ) => {
    const next = education.map((row, idx) =>
      idx === index ? { ...row, ...patch } : row
    );
    updateField('education', next);
  };

  const addEducationRow = () => {
    if (education.length >= CANDIDATE_PROFILE_LIMITS.educationMaxItems) return;
    updateField('education', [
      ...education,
      { degree: '', institution: '', year: '' },
    ]);
  };

  const removeEducationRow = (index: number) => {
    updateField(
      'education',
      education.filter((_, idx) => idx !== index)
    );
  };

  const [extractionNotes, setExtractionNotes] = useState<string[]>([]);
  const [truncationWarnings, setTruncationWarnings] = useState<string[]>([]);

  // Semantic RAG Retrieval test query
  const [ragQuery, setRagQuery] = useState('');

  const populateFormFromProfile = (prof: CandidateProfileInput, dirty = true) => {
    setDraft({
      accountId: account.userId,
      profileKey: currentProfileKey,
      dirty,
      values: buildProfileFormValues(prof),
    });
  };

  const handleParseDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    setParseError(null);
    setStatusBanner(null);

    if (!selectedFile && !pastedCvText.trim()) {
      setParseError('Upload a PDF/DOCX file or paste your resume text to extract profile data.');
      return;
    }

    if (selectedFile && selectedFile.size > MAX_RESUME_FILE_BYTES) {
      setParseError(
        'Selected resume file exceeds the 4 MB upload limit. Please compress your PDF/DOCX or paste your CV text below.'
      );
      return;
    }

    setIsParsing(true);
    try {
      const formData = new FormData();
      if (selectedFile) {
        formData.append('file', selectedFile);
      } else {
        formData.append('rawText', pastedCvText);
      }

      const res = await fetch('/api/cv/parse', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to parse resume document.');
      }

      const warnings: string[] = Array.isArray(json.truncationWarnings)
        ? json.truncationWarnings
        : [];
      const warningSet = new Set(warnings);
      const notes: string[] = Array.isArray(json.extractionNotes)
        ? json.extractionNotes.filter((n: string) => !warningSet.has(n))
        : [];

      populateFormFromProfile(json.extractedProfile, true);
      setPendingRawText(json.document.cleanText);
      setPendingSourceType(json.document.sourceType);
      setPendingFileName(json.document.fileName);
      setTruncationWarnings(warnings);
      setExtractionNotes(notes);
      setStatusBanner(
        `Extracted ${json.document.wordCount} words (${json.chunksPreview?.length ?? 0} semantic RAG chunks). Review and confirm the extracted fields below.`
      );
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Error parsing resume.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleApproveAndSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setParseError(null);

    const parsedYears =
      yearsOfExperience.trim() !== ''
        ? Number.parseFloat(yearsOfExperience)
        : undefined;

    const cleanedSkills = skillsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const cleanedExperiences: NonNullable<CandidateProfileInput['experiences']> =
      experiences
        .map((exp) => ({
          role: exp.role.trim() || undefined,
          company: exp.company.trim() || undefined,
          duration: exp.duration.trim() || undefined,
          description: exp.description.trim() || undefined,
        }))
        .filter(
          (exp) =>
            Boolean(exp.role) ||
            Boolean(exp.company) ||
            Boolean(exp.duration) ||
            Boolean(exp.description)
        );

    const cleanedProjects: NonNullable<CandidateProfileInput['projects']> =
      projects
        .filter(
          (proj) =>
            Boolean(proj.name.trim()) ||
            Boolean(proj.evidence.trim()) ||
            Boolean(proj.description?.trim())
        )
        .map((proj) => ({
          name: proj.name.trim() || 'Featured Project',
          evidence:
            proj.evidence.trim() ||
            proj.description?.trim() ||
            proj.name.trim(),
          ...(proj.description?.trim()
            ? { description: proj.description.trim() }
            : {}),
          ...(Array.isArray(proj.technologies) && proj.technologies.length > 0
            ? { technologies: proj.technologies }
            : {}),
        }));

    const cleanedEducation: NonNullable<CandidateProfileInput['education']> =
      education
        .map((edu) => ({
          degree: edu.degree.trim() || undefined,
          institution: edu.institution.trim() || undefined,
          year: edu.year.trim() || undefined,
        }))
        .filter(
          (edu) =>
            Boolean(edu.degree) || Boolean(edu.institution) || Boolean(edu.year)
        );

    const updatedProfile: CandidateProfileInput = {
      fullName: fullName.trim() || undefined,
      targetRole: targetRole.trim() || undefined,
      experienceLevel,
      yearsOfExperience:
        parsedYears !== undefined && !Number.isNaN(parsedYears)
          ? parsedYears
          : undefined,
      summary: summary.trim() || undefined,
      skills: cleanedSkills,
      ...(cleanedExperiences.length > 0 ? { experiences: cleanedExperiences } : {}),
      projects: cleanedProjects,
      ...(cleanedEducation.length > 0 ? { education: cleanedEducation } : {}),
      ...(formValues.excludedSkills && formValues.excludedSkills.length > 0
        ? { excludedSkills: formValues.excludedSkills }
        : {}),
      ...(formValues.constraints && formValues.constraints.length > 0
        ? { constraints: formValues.constraints }
        : {}),
      ...(formValues.workModePreference
        ? { workModePreference: formValues.workModePreference }
        : {}),
      isDemoFixture: false,
    };

    const validation = candidateProfileInputSchema.safeParse(updatedProfile);
    if (!validation.success) {
      setStatusBanner(null);
      setParseError(formatCandidateProfileValidationError(validation.error));
      return;
    }

    const hasNewParsedCv = Boolean(pendingRawText.trim());
    const hadCvTruncation = truncationWarnings.length > 0 && hasNewParsedCv;
    const existingActiveRawText = activeResume?.rawText?.trim() || '';

    const rawForRag = hasNewParsedCv
      ? pendingRawText.trim()
      : existingActiveRawText ||
        [
          fullName,
          targetRole,
          summary ? `Summary\n${summary}` : '',
          cleanedSkills.length > 0 ? `Skills\n${cleanedSkills.join(', ')}` : '',
          cleanedExperiences.length > 0
            ? `Experience\n${cleanedExperiences
                .map(
                  (exp) =>
                    `${[exp.role, exp.company].filter(Boolean).join(' — ')}${exp.duration ? ` (${exp.duration})` : ''}${exp.description ? `\n- ${exp.description}` : ''}`
                )
                .join('\n')}`
            : '',
          cleanedProjects.length > 0
            ? `Projects\n${cleanedProjects
                .map((p) => `${p.name || 'Project'}\n- ${p.evidence || ''}`)
                .join('\n')}`
            : '',
          cleanedEducation.length > 0
            ? `Education\n${cleanedEducation
                .map(
                  (ed) =>
                    `${[ed.degree, ed.institution].filter(Boolean).join(' — ')}${ed.year ? ` (${ed.year})` : ''}`
                )
                .join('\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n');

    const sourceTypeForSave = hasNewParsedCv
      ? pendingSourceType
      : (activeResume?.sourceType ?? 'text');
    const fileNameForSave = hasNewParsedCv
      ? pendingFileName
      : activeResume?.fileName;

    if (rawForRag.length >= 15) {
      const created = addResumeVersion({
        label:
          versionLabel.trim() ||
          fileNameForSave ||
          `Verified Profile v${resumes.length + 1}`,
        sourceType: sourceTypeForSave,
        fileName: fileNameForSave,
        rawText: rawForRag,
        extractedProfile: updatedProfile,
        approveAndActivate: true,
      });
      if (!created) {
        setStatusBanner(null);
        setParseError(
          'Could not save profile to browser storage (storage quota full or blocked). Export a backup or free browser storage and retry.'
        );
        return;
      }
      setVersionLabel('');
      setPendingRawText('');
      setTruncationWarnings([]);
      setDraft(null);
      setStatusBanner(
        `Saved & activated ${created.label} (v${created.versionNumber}) with ${created.chunkCount} tenant-isolated RAG vector chunk(s).${
          hadCvTruncation ? ' Full unshortened CV text is preserved in this resume version.' : ''
        }`
      );
    } else {
      const saved = saveCandidateProfile(updatedProfile);
      if (!saved) {
        setStatusBanner(null);
        setParseError(
          'Could not save profile to browser storage (storage quota full or blocked). Export a backup or free browser storage and retry.'
        );
        return;
      }
      setTruncationWarnings([]);
      setDraft(null);
      setStatusBanner('Candidate profile saved and activated.');
    }
  };

  const retrievedChunks = ragQuery.trim()
    ? retrieveRagEvidence(ragQuery, 3)
    : [];

  return (
    <div className="w-full max-w-6xl mx-auto py-8 px-4 sm:px-6 lg:px-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          CV Intelligence & Candidate Profile (RAG)
        </h1>
        <p className="mt-1 text-muted-foreground">
          Upload a PDF or DOCX resume (or paste CV text), review extracted facts, manage resume versions, and test user-isolated semantic retrieval.
        </p>
      </div>

      {profileNormalizationWarnings.length > 0 && (
        <div
          data-testid="legacy-profile-limit-notice"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">
              Your saved profile exceeds current field limits — your stored data has not been shortened.
            </p>
            {customProfile && (
              <button
                type="button"
                onClick={() => {
                  setParseError(null);
                  populateFormFromProfile(customProfile, true);
                }}
                className="text-xs font-semibold px-3 py-1.5 rounded-md border border-border bg-card hover:bg-muted transition-colors"
              >
                Apply Schema-Fitted Shortening to Form
              </button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Unrelated actions (such as adding job applications) keep your full saved profile intact in storage. While over the limit, AI tools use a shortened copy:
          </p>
          <ul className="list-disc pl-5 text-xs space-y-0.5">
            {profileNormalizationWarnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {statusBanner && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-foreground"
        >
          {statusBanner}
        </div>
      )}

      {parseError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {parseError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Step 1: Document Ingestion */}
        <section className="lg:col-span-5 bg-card border border-border rounded-xl p-6 space-y-5 h-fit">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              1. Import Resume Document
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Supports PDF (.pdf), Word (.docx), or pasted text (max 4 MB, validated by file signature).
            </p>
          </div>

          <form onSubmit={handleParseDocument} className="space-y-4">
            <div>
              <label
                htmlFor="cv-file-upload"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Upload PDF or DOCX Resume
              </label>
              <input
                id="cv-file-upload"
                type="file"
                accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  if (file && file.size > MAX_RESUME_FILE_BYTES) {
                    setStatusBanner(null);
                    setParseError(
                      'Selected resume file exceeds the 4 MB upload limit. Please compress your PDF/DOCX or paste your CV text below.'
                    );
                  } else if (parseError) {
                    setParseError(null);
                  }
                }}
                className="w-full text-sm text-foreground file:mr-3 file:px-3 file:py-1.5 file:rounded-md file:border file:border-border file:bg-muted file:text-foreground file:text-xs file:font-medium"
              />
            </div>

            <div>
              <label
                htmlFor="cv-paste-text"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Or Paste Resume Text
              </label>
              <textarea
                id="cv-paste-text"
                rows={7}
                value={pastedCvText}
                onChange={(e) => setPastedCvText(e.target.value)}
                placeholder="Paste your CV sections (Summary, Skills, Experience, Projects, Education)..."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <button
              type="submit"
              disabled={isParsing}
              className="w-full px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-95 disabled:opacity-50"
            >
              {isParsing ? 'Parsing & Chunking...' : 'Parse & Extract Facts'}
            </button>
          </form>

          {/* Version History */}
          <div className="pt-4 border-t border-border space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Saved Resume Versions ({resumes.length})
            </h3>
            {resumes.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {isUsingDemoFixture
                  ? 'No personal resume saved yet (using labeled demo fixture).'
                  : 'Profile saved without versioned document.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {resumes.map((ver) => (
                  <li
                    key={ver.id}
                    className="p-3 rounded-lg border border-border bg-muted/40 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground truncate">
                        v{ver.versionNumber} — {ver.label}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {ver.sourceType.toUpperCase()} · {ver.chunkCount} RAG chunk(s)
                      </div>
                    </div>
                    {ver.isActive ? (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-primary text-primary-foreground">
                        Active
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          activateResumeVersion(ver.id);
                          setDraft(null);
                        }}
                        className="text-xs font-medium px-2.5 py-1 rounded border border-border bg-card hover:bg-muted"
                      >
                        Activate
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Step 2: Human Review & Correction */}
        <section className="lg:col-span-7 bg-card border border-border rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              2. Review, Edit & Activate Verified Profile
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              HIT.AI never invents experience. Verify your extracted profile before using it in job decisions and cover letters.
            </p>
          </div>

          {truncationWarnings.length > 0 && (
            <div
              data-testid="cv-truncation-warning"
              className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-foreground space-y-1.5"
            >
              <p className="font-semibold">
                Some extracted CV sections were shortened to fit structured profile field limits (your full CV text is still saved with the resume version and RAG chunks):
              </p>
              <ul className="list-disc pl-5 space-y-0.5">
                {truncationWarnings.map((warning, idx) => (
                  <li key={idx}>{warning}</li>
                ))}
              </ul>
            </div>
          )}

          {extractionNotes.length > 0 && (
            <ul className="rounded-lg bg-muted p-3 text-xs text-muted-foreground list-disc pl-5 space-y-1">
              {extractionNotes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          )}

          <form onSubmit={handleApproveAndSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="profile-fullname"
                  className="block text-sm font-medium text-foreground mb-1"
                >
                  Full Name
                </label>
                <input
                  id="profile-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => updateField('fullName', e.target.value)}
                  placeholder="e.g. Deniz Kaya"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-target-role"
                  className="block text-sm font-medium text-foreground mb-1"
                >
                  Target Role
                </label>
                <input
                  id="profile-target-role"
                  type="text"
                  value={targetRole}
                  onChange={(e) => updateField('targetRole', e.target.value)}
                  placeholder="e.g. Full-Stack Software Engineer"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div>
                <label
                  htmlFor="profile-seniority"
                  className="block text-sm font-medium text-foreground mb-1"
                >
                  Seniority Level
                </label>
                <select
                  id="profile-seniority"
                  value={experienceLevel}
                  onChange={(e) => updateField('experienceLevel', e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="Intern">Intern</option>
                  <option value="Junior">Junior</option>
                  <option value="Mid">Mid</option>
                  <option value="Senior">Senior</option>
                  <option value="Unknown">Unspecified / Unknown</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="profile-years"
                  className="block text-sm font-medium text-foreground mb-1"
                >
                  Verified Years of Experience
                </label>
                <input
                  id="profile-years"
                  type="number"
                  min="0"
                  max="40"
                  step="0.5"
                  value={yearsOfExperience}
                  onChange={(e) => updateField('yearsOfExperience', e.target.value)}
                  placeholder="e.g. 2"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="profile-skills"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Verified Skills (comma-separated)
              </label>
              <input
                id="profile-skills"
                type="text"
                value={skillsInput}
                onChange={(e) => updateField('skillsInput', e.target.value)}
                placeholder="TypeScript, React, Next.js, Node.js, PostgreSQL, Docker"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div>
              <label
                htmlFor="profile-summary"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Professional Summary
              </label>
              <textarea
                id="profile-summary"
                rows={2}
                value={summary}
                onChange={(e) => updateField('summary', e.target.value)}
                placeholder="Brief summary of your verified experience and core stack..."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            {/* Multi-item Projects Editor */}
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Projects ({projects.length})
                </h3>
                <button
                  type="button"
                  onClick={addProjectRow}
                  disabled={
                    projects.length >= CANDIDATE_PROFILE_LIMITS.projectsMaxItems
                  }
                  className="text-xs font-medium px-2.5 py-1 rounded border border-border bg-background text-foreground hover:bg-muted disabled:opacity-50"
                >
                  + Add Project
                </button>
              </div>
              {projects.map((proj, idx) => {
                const nameId =
                  idx === 0
                    ? 'profile-project-name'
                    : `profile-project-name-${idx}`;
                const evidenceId =
                  idx === 0
                    ? 'profile-project-evidence'
                    : `profile-project-evidence-${idx}`;
                const nameLabel =
                  idx === 0
                    ? 'Key Project / Role Title'
                    : `Project #${idx + 1} Title`;
                const evidenceLabel =
                  idx === 0
                    ? 'Key Project / Experience Evidence'
                    : `Project #${idx + 1} Evidence`;

                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-3 rounded-lg border border-border/70 bg-muted/20 p-3"
                  >
                    <div className="sm:col-span-4">
                      <label
                        htmlFor={nameId}
                        className="block text-sm font-medium text-foreground mb-1"
                      >
                        {nameLabel}
                      </label>
                      <input
                        id={nameId}
                        type="text"
                        value={proj.name}
                        onChange={(e) =>
                          updateProjectRow(idx, { name: e.target.value })
                        }
                        placeholder="e.g. Hit.AI Platform"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div
                      className={
                        projects.length > 1 ? 'sm:col-span-7' : 'sm:col-span-8'
                      }
                    >
                      <label
                        htmlFor={evidenceId}
                        className="block text-sm font-medium text-foreground mb-1"
                      >
                        {evidenceLabel}
                      </label>
                      <input
                        id={evidenceId}
                        type="text"
                        value={proj.evidence}
                        onChange={(e) =>
                          updateProjectRow(idx, { evidence: e.target.value })
                        }
                        placeholder="Concrete technologies built, tested, and shipped..."
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    {projects.length > 1 && (
                      <div className="sm:col-span-1 flex items-end">
                        <button
                          type="button"
                          onClick={() => removeProjectRow(idx)}
                          aria-label={`Remove Project #${idx + 1}`}
                          className="w-full px-2 py-2 rounded-lg border border-border bg-background text-xs font-medium text-foreground hover:bg-muted"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Multi-item Work Experience Editor */}
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Work Experience ({experiences.length})
                </h3>
                <button
                  type="button"
                  onClick={addExperienceRow}
                  disabled={
                    experiences.length >=
                    CANDIDATE_PROFILE_LIMITS.experiencesMaxItems
                  }
                  className="text-xs font-medium px-2.5 py-1 rounded border border-border bg-background text-foreground hover:bg-muted disabled:opacity-50"
                >
                  + Add Experience
                </button>
              </div>
              {experiences.map((exp, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor={`profile-exp-role-${idx}`}
                        className="block text-xs font-medium text-foreground mb-1"
                      >
                        Experience #{idx + 1} Role
                      </label>
                      <input
                        id={`profile-exp-role-${idx}`}
                        type="text"
                        value={exp.role}
                        onChange={(e) =>
                          updateExperienceRow(idx, { role: e.target.value })
                        }
                        placeholder="e.g. Software Engineer"
                        className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`profile-exp-company-${idx}`}
                        className="block text-xs font-medium text-foreground mb-1"
                      >
                        Experience #{idx + 1} Company
                      </label>
                      <input
                        id={`profile-exp-company-${idx}`}
                        type="text"
                        value={exp.company}
                        onChange={(e) =>
                          updateExperienceRow(idx, { company: e.target.value })
                        }
                        placeholder="e.g. CloudScale"
                        className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`profile-exp-duration-${idx}`}
                        className="block text-xs font-medium text-foreground mb-1"
                      >
                        Experience #{idx + 1} Duration
                      </label>
                      <input
                        id={`profile-exp-duration-${idx}`}
                        type="text"
                        value={exp.duration}
                        onChange={(e) =>
                          updateExperienceRow(idx, { duration: e.target.value })
                        }
                        placeholder="e.g. 2022 - Present"
                        className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                    <div className="flex-1">
                      <label
                        htmlFor={`profile-exp-description-${idx}`}
                        className="block text-xs font-medium text-foreground mb-1"
                      >
                        Experience #{idx + 1} Description
                      </label>
                      <input
                        id={`profile-exp-description-${idx}`}
                        type="text"
                        value={exp.description}
                        onChange={(e) =>
                          updateExperienceRow(idx, {
                            description: e.target.value,
                          })
                        }
                        placeholder="Key systems built and verified engineering impact..."
                        className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeExperienceRow(idx)}
                      aria-label={`Remove Experience #${idx + 1}`}
                      className="px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Multi-item Education Preservation & Editor */}
            <div className="space-y-3 pt-2 border-t border-border">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  Education ({education.length})
                </h3>
                <button
                  type="button"
                  onClick={addEducationRow}
                  disabled={
                    education.length >=
                    CANDIDATE_PROFILE_LIMITS.educationMaxItems
                  }
                  className="text-xs font-medium px-2.5 py-1 rounded border border-border bg-background text-foreground hover:bg-muted disabled:opacity-50"
                >
                  + Add Education
                </button>
              </div>
              {education.map((edu, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-3 rounded-lg border border-border/70 bg-muted/20 p-3"
                >
                  <div className="sm:col-span-5">
                    <label
                      htmlFor={`profile-edu-degree-${idx}`}
                      className="block text-xs font-medium text-foreground mb-1"
                    >
                      Education #{idx + 1} Degree
                    </label>
                    <input
                      id={`profile-edu-degree-${idx}`}
                      type="text"
                      value={edu.degree}
                      onChange={(e) =>
                        updateEducationRow(idx, { degree: e.target.value })
                      }
                      placeholder="e.g. B.Sc. Computer Science"
                      className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label
                      htmlFor={`profile-edu-institution-${idx}`}
                      className="block text-xs font-medium text-foreground mb-1"
                    >
                      Education #{idx + 1} Institution
                    </label>
                    <input
                      id={`profile-edu-institution-${idx}`}
                      type="text"
                      value={edu.institution}
                      onChange={(e) =>
                        updateEducationRow(idx, { institution: e.target.value })
                      }
                      placeholder="e.g. METU"
                      className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label
                      htmlFor={`profile-edu-year-${idx}`}
                      className="block text-xs font-medium text-foreground mb-1"
                    >
                      Education #{idx + 1} Year
                    </label>
                    <input
                      id={`profile-edu-year-${idx}`}
                      type="text"
                      value={edu.year}
                      onChange={(e) =>
                        updateEducationRow(idx, { year: e.target.value })
                      }
                      placeholder="2022"
                      className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>
                  <div className="sm:col-span-1 flex items-end">
                    <button
                      type="button"
                      onClick={() => removeEducationRow(idx)}
                      aria-label={`Remove Education #${idx + 1}`}
                      className="w-full px-2 py-1.5 rounded-lg border border-border bg-background text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label
                  htmlFor="version-label"
                  className="block text-xs font-medium text-muted-foreground mb-1"
                >
                  Version Label (optional)
                </label>
                <input
                  id="version-label"
                  type="text"
                  value={versionLabel}
                  onChange={(e) => setVersionLabel(e.target.value)}
                  placeholder="e.g. Full-Stack Resume 2026"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-95"
                >
                  Approve & Save Active Profile
                </button>
              </div>
            </div>
          </form>

          {/* Semantic RAG Evidence Tester */}
          <div className="pt-6 border-t border-border space-y-3">
            <h3 className="text-base font-semibold text-foreground">
              3. Semantic RAG Evidence Inspector
            </h3>
            <p className="text-xs text-muted-foreground">
              {activeResume
                ? `Querying active ${activeResume.label} (v${activeResume.versionNumber}, ${activeResume.chunkCount} indexed 128-d vector chunks) with strict tenant isolation.`
                : 'Save a resume version above to query your indexed 128-d semantic CV chunks.'}
            </p>
            <div>
              <label htmlFor="rag-search-query" className="sr-only">
                Test semantic evidence retrieval
              </label>
              <input
                id="rag-search-query"
                type="text"
                disabled={!activeResume}
                value={ragQuery}
                onChange={(e) => setRagQuery(e.target.value)}
                placeholder="Type job requirements (e.g., PostgreSQL Docker Playwright API) to inspect retrieved CV citations..."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground disabled:opacity-50"
              />
            </div>

            {ragQuery.trim() && (
              <div className="space-y-2">
                {retrievedChunks.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No matching chunks above similarity threshold found in your active resume.
                  </p>
                ) : (
                  retrievedChunks.map((chunk) => (
                    <div
                      key={chunk.id}
                      className="rounded-lg border border-border bg-muted/40 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-primary">
                          {chunk.citation}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          score: {chunk.similarity.toFixed(3)}
                        </span>
                      </div>
                      <p className="text-xs text-foreground leading-relaxed">
                        {chunk.content}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
