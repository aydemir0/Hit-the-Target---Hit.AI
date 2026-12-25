export const EMBEDDING_DIMENSION = 128;

/**
 * Curated semantic concept clusters mapped onto dimensions 0..15 so synonyms and
 * related engineering concepts share dense semantic subspace coordinates.
 */
const SEMANTIC_CONCEPT_CLUSTERS: Array<{ dim: number; weight: number; rx: RegExp }> = [
  { dim: 0, weight: 2.2, rx: /\b(?:react|reactjs|next\.?js|nextjs|vue|angular|frontend|ui|ux|dom)\b/gi },
  { dim: 1, weight: 2.0, rx: /\b(?:html5?|css3?|tailwind|responsive|design\s+system|styling)\b/gi },
  { dim: 2, weight: 2.2, rx: /\b(?:typescript|javascript|ecmascript|es6|tsx|jsx)\b/gi },
  { dim: 3, weight: 2.2, rx: /\b(?:node\.?js|nodejs|express|nestjs|backend|api|rest|restful|graphql|microservice)\b/gi },
  { dim: 4, weight: 2.4, rx: /\b(?:sql|postgresql|postgres|pgvector|mysql|database|relational|query|schema|rls|supabase)\b/gi },
  { dim: 5, weight: 2.2, rx: /\b(?:redis|mongodb|nosql|caching|cache|firebase)\b/gi },
  { dim: 6, weight: 2.4, rx: /\b(?:docker|container|containerized|kubernetes|k8s|helm|orchestration)\b/gi },
  { dim: 7, weight: 2.4, rx: /\b(?:aws|amazon\s+web\s+services|gcp|google\s+cloud|azure|cloud|serverless)\b/gi },
  { dim: 8, weight: 2.3, rx: /\b(?:terraform|iac|infrastructure|ci\/cd|github\s+actions|devops|platform|linux)\b/gi },
  { dim: 9, weight: 2.3, rx: /\b(?:python|fastapi|django|flask)\b/gi },
  { dim: 10, weight: 2.4, rx: /\b(?:ai|llm|rag|embeddings?|vector|semantic|machine\s+learning|pytorch|nlp)\b/gi },
  { dim: 11, weight: 2.3, rx: /\b(?:c#|csharp|\.net|dotnet|java|spring\s+boot|enterprise)\b/gi },
  { dim: 12, weight: 2.3, rx: /\b(?:golang|\bgo\b|rust|concurrency|high[-\s]+throughput|distributed)\b/gi },
  { dim: 13, weight: 2.4, rx: /\b(?:testing|vitest|jest|playwright|e2e|qa|tdd|accessibility|wcag|axe)\b/gi },
  { dim: 14, weight: 2.2, rx: /\b(?:security|authentication|authorization|oauth|jwt|owasp|encryption|rate\s+limit)\b/gi },
  { dim: 15, weight: 2.2, rx: /\b(?:senior|staff|principal|architect|architecture|leadership|lead|mentored)\b/gi },
];

function fnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Produces an L2-normalized 128-dimensional semantic + feature-hashed embedding vector
 * directly compatible with PostgreSQL `pgvector` (`vector(128)`) and zero-cost local execution.
 */
export function generateDeterministicEmbedding(text: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIMENSION);
  const normalized = (text || '').toLowerCase().trim();

  if (!normalized) {
    vec[0] = 1;
    return Array.from(vec);
  }

  // 1. Dense semantic concept cluster activations (dims 0..15)
  for (const cluster of SEMANTIC_CONCEPT_CLUSTERS) {
    const matches = normalized.match(cluster.rx);
    if (matches && matches.length > 0) {
      vec[cluster.dim] += cluster.weight * (1 + Math.log1p(matches.length));
    }
  }

  // 2. Signed feature-hashed token unigrams & bigrams (dims 16..127)
  const tokens = normalized
    .replace(/[^a-z0-9.#+-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  const hashBucketCount = EMBEDDING_DIMENSION - 16;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const h = fnv1aHash(tok);
    const bucket = 16 + (h % hashBucketCount);
    const sign = (h & 0x10000) !== 0 ? 1 : -1;
    vec[bucket] += sign * 1.0;

    if (i + 1 < tokens.length) {
      const bigram = `${tok}_${tokens[i + 1]}`;
      const bh = fnv1aHash(bigram);
      const bBucket = 16 + (bh % hashBucketCount);
      const bSign = (bh & 0x10000) !== 0 ? 1 : -1;
      vec[bBucket] += bSign * 0.65;
    }
  }

  // 3. L2 normalization to unit sphere
  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIMENSION; i++) {
    normSq += vec[i]! * vec[i]!;
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) {
    vec[0] = 1;
    return Array.from(vec);
  }

  const out = new Array<number>(EMBEDDING_DIMENSION);
  for (let i = 0; i < EMBEDDING_DIMENSION; i++) {
    out[i] = Number((vec[i]! / norm).toFixed(6));
  }
  return out;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i]!;
    const vb = b[i]!;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
