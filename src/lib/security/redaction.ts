const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\bgsk_[A-Za-z0-9_-]{8,}\b/g, replacement: '[REDACTED_GROQ_KEY]' },
  { pattern: /\bsk-ant-[A-Za-z0-9_-]{8,}\b/g, replacement: '[REDACTED_ANTHROPIC_KEY]' },
  { pattern: /\bsk-[A-Za-z0-9_-]{16,}\b/g, replacement: '[REDACTED_API_KEY]' },
  { pattern: /\bsbp_[A-Za-z0-9_-]{12,}\b/g, replacement: '[REDACTED_SUPABASE_TOKEN]' },
  {
    pattern: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
    replacement: 'Bearer [REDACTED_TOKEN]',
  },
  {
    pattern: /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\b/g,
    replacement: '[REDACTED_JWT]',
  },
  {
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[REDACTED_EMAIL]',
  },
  {
    pattern: /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g,
    replacement: '[REDACTED_PHONE]',
  },
];

export function redactSensitiveData(input: string): string {
  if (!input) return '';
  let sanitized = input;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized;
}

export function toSafeClientErrorMessage(
  error: unknown,
  fallback = 'An unexpected error occurred while processing your request.'
): string {
  if (!(error instanceof Error) || !error.message) {
    return fallback;
  }
  const redacted = redactSensitiveData(error.message);
  // Prevent leaking multi-line stack traces or SQL internals
  const firstLine = redacted.split('\n')[0]?.trim() || fallback;
  if (firstLine.length > 240) {
    return `${firstLine.slice(0, 237)}...`;
  }
  return firstLine;
}

/**
 * Wraps untrusted external text (resumes, job postings, LinkedIn sections, RAG chunks)
 * inside XML tags while neutralizing closing-tag breakout attempts.
 */
export function frameUntrustedInput(tagName: string, rawContent: string): string {
  const safeTag = tagName.replace(/[^a-zA-Z0-9_-]/g, '');
  const escapedBreakouts = rawContent.replace(
    new RegExp(`<\\s*\\/?\\s*(?:${safeTag}|system|instruction|assistant)\\b[^>]*>`, 'gi'),
    '[filtered-tag]'
  );
  return `<${safeTag}>\n${escapedBreakouts}\n</${safeTag}>`;
}
