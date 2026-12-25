import type { SupabaseClient } from '@supabase/supabase-js';
import { extractMatchingTechnologies } from '@/lib/ai/tools/inspect-job-posting';
import type { CandidateResumeChunk } from '@/lib/ai/decision-engine';
import type { IndexedResumeChunk } from './chunker';
import { cosineSimilarity, generateDeterministicEmbedding } from './embeddings';

export interface RetrievedChunkResult extends CandidateResumeChunk {
  userId: string;
  resumeId: string;
  versionNumber: number;
  chunkIndex: number;
  section: string;
  citation: string;
  similarity: number;
}

export interface RetrieveQueryOptions {
  userId: string;
  query: string;
  resumeId?: string;
  section?: string;
  topK?: number;
  minScore?: number;
}

export class InMemoryTenantVectorStore {
  private chunks: IndexedResumeChunk[] = [];

  indexChunks(newChunks: IndexedResumeChunk[]): void {
    if (newChunks.length === 0) return;
    const pairsToReplace = new Set(
      newChunks.map((c) => `${c.userId}::${c.resumeId}`)
    );
    this.chunks = this.chunks.filter(
      (existing) => !pairsToReplace.has(`${existing.userId}::${existing.resumeId}`)
    );
    this.chunks.push(...newChunks.map((c) => structuredClone(c)));
  }

  deleteUserChunks(userId: string): void {
    this.chunks = this.chunks.filter((c) => c.userId !== userId);
  }

  retrieve(options: RetrieveQueryOptions): RetrievedChunkResult[] {
    const {
      userId,
      query,
      resumeId,
      section,
      topK = 4,
      minScore = 0.12,
    } = options;

    if (!userId || !userId.trim()) {
      throw new Error('Tenant isolation error: userId is required for RAG retrieval.');
    }

    // Strict tenant + metadata filtering BEFORE similarity scoring
    const eligible = this.chunks.filter((chunk) => {
      if (chunk.userId !== userId) return false;
      if (resumeId && chunk.resumeId !== resumeId) return false;
      if (section && chunk.section.toLowerCase() !== section.toLowerCase()) {
        return false;
      }
      return true;
    });

    if (eligible.length === 0) return [];

    const queryEmbedding = generateDeterministicEmbedding(query);
    const queryTechs = new Set(
      extractMatchingTechnologies(query, { includeExtended: true }).map((t) =>
        t.toLowerCase()
      )
    );

    const scored: RetrievedChunkResult[] = [];

    for (const chunk of eligible) {
      const semanticSim = cosineSimilarity(queryEmbedding, chunk.embedding);
      let lexicalBoost = 0;
      if (queryTechs.size > 0 && chunk.technologies.length > 0) {
        const hits = chunk.technologies.filter((t) =>
          queryTechs.has(t.toLowerCase())
        ).length;
        lexicalBoost = hits / queryTechs.size;
      }

      const hybridScore = Number(
        (0.72 * Math.max(0, semanticSim) + 0.28 * lexicalBoost).toFixed(4)
      );

      if (hybridScore >= minScore) {
        const citation = `[Resume v${chunk.versionNumber} · ${chunk.section} · Chunk #${chunk.chunkIndex + 1}]`;
        scored.push({
          id: chunk.id,
          userId: chunk.userId,
          resumeId: chunk.resumeId,
          versionNumber: chunk.versionNumber,
          chunkIndex: chunk.chunkIndex,
          section: chunk.section,
          source: `Resume v${chunk.versionNumber} (${chunk.section})`,
          citation,
          content: chunk.content,
          similarity: hybridScore,
        });
      }
    }

    return scored
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, Math.max(1, topK));
  }
}

/**
 * Executes semantic retrieval against PostgreSQL `pgvector` via the RLS-protected
 * `match_resume_chunks` RPC defined in `20261225000200_rls_policies_and_vector_rpc.sql`.
 */
export async function retrieveFromSupabasePgVector(
  supabase: SupabaseClient,
  options: RetrieveQueryOptions
): Promise<RetrievedChunkResult[]> {
  if (!options.userId?.trim()) {
    throw new Error('Tenant isolation error: userId is required for pgvector retrieval.');
  }

  const queryEmbedding = generateDeterministicEmbedding(options.query);
  const { data, error } = await supabase.rpc('match_resume_chunks', {
    query_embedding: queryEmbedding,
    match_count: options.topK ?? 4,
    filter_resume_id: options.resumeId ?? null,
    filter_section: options.section ?? null,
  });

  if (error || !Array.isArray(data)) {
    return [];
  }

  return data.map(
    (row: {
      id: string;
      resume_id: string;
      chunk_index: number;
      section: string;
      content: string;
      metadata?: { versionNumber?: number };
      similarity: number;
    }) => {
      const versionNumber = row.metadata?.versionNumber ?? 1;
      const citation = `[Resume v${versionNumber} · ${row.section} · Chunk #${row.chunk_index + 1}]`;
      return {
        id: row.id,
        userId: options.userId,
        resumeId: row.resume_id,
        versionNumber,
        chunkIndex: row.chunk_index,
        section: row.section,
        source: `Resume v${versionNumber} (${row.section})`,
        citation,
        content: row.content,
        similarity: Number((row.similarity ?? 0).toFixed(4)),
      };
    }
  );
}
