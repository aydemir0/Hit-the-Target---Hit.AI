-- HIT.AI Phase 4 & Phase 5 Row Level Security (RLS) & Tenant-Isolated pgvector RPC
-- Version: 20261225000200
-- Security invariant: Every table forces RLS and restricts SELECT/INSERT/UPDATE/DELETE strictly to (SELECT auth.uid()) = user_id.

ALTER TABLE public.user_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_accounts FORCE ROW LEVEL SECURITY;

ALTER TABLE public.candidate_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.candidate_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_skills FORCE ROW LEVEL SECURITY;

ALTER TABLE public.candidate_education ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_education FORCE ROW LEVEL SECURITY;

ALTER TABLE public.candidate_experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_experiences FORCE ROW LEVEL SECURITY;

ALTER TABLE public.candidate_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_projects FORCE ROW LEVEL SECURITY;

ALTER TABLE public.resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resumes FORCE ROW LEVEL SECURITY;

ALTER TABLE public.resume_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resume_chunks FORCE ROW LEVEL SECURITY;

ALTER TABLE public.job_postings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_postings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.job_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_applications FORCE ROW LEVEL SECURITY;

ALTER TABLE public.ai_analysis_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_analysis_results FORCE ROW LEVEL SECURITY;

ALTER TABLE public.interview_practice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_practice_sessions FORCE ROW LEVEL SECURITY;

-- Strict Owner-Only Policies across all 12 tables
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'user_accounts',
    'candidate_profiles',
    'candidate_skills',
    'candidate_education',
    'candidate_experiences',
    'candidate_projects',
    'resumes',
    'resume_chunks',
    'job_postings',
    'job_applications',
    'ai_analysis_results',
    'interview_practice_sessions'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);',
      tbl || '_select_own',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);',
      tbl || '_insert_own',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);',
      tbl || '_update_own',
      tbl
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);',
      tbl || '_delete_own',
      tbl
    );
  END LOOP;
END;
$$;

-- Tenant-isolated pgvector semantic search RPC (SECURITY INVOKER so RLS is double-enforced)
CREATE OR REPLACE FUNCTION public.match_resume_chunks(
  query_embedding vector(128),
  match_count INTEGER DEFAULT 5,
  filter_resume_id UUID DEFAULT NULL,
  filter_section TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  resume_id UUID,
  chunk_index INTEGER,
  section TEXT,
  content TEXT,
  metadata JSONB,
  similarity FLOAT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    rc.id,
    rc.resume_id,
    rc.chunk_index,
    rc.section,
    rc.content,
    rc.metadata,
    1 - (rc.embedding <=> query_embedding) AS similarity
  FROM public.resume_chunks rc
  WHERE rc.user_id = (SELECT auth.uid())
    AND (filter_resume_id IS NULL OR rc.resume_id = filter_resume_id)
    AND (filter_section IS NULL OR rc.section = filter_section)
  ORDER BY rc.embedding <=> query_embedding
  LIMIT LEAST(GREATEST(match_count, 1), 20);
$$;
