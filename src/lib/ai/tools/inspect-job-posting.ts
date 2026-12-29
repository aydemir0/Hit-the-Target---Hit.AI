import { z } from 'zod';
import { tool } from 'ai';

export type SeniorityLevel = 'Intern' | 'Junior' | 'Mid' | 'Senior' | 'Unknown';

interface TechPattern {
  canonical: string;
  isCoreVocabulary: boolean;
  patterns: RegExp[];
}

export const TECH_TAXONOMY: TechPattern[] = [
  // Core 15 vocabulary items (maintains backward compatibility with generative UI findings)
  { canonical: 'TypeScript', isCoreVocabulary: true, patterns: [/\btypescript\b/i, /\bts\b/i] },
  { canonical: 'JavaScript', isCoreVocabulary: true, patterns: [/\bjavascript\b/i, /\becmascript\b/i, /\bes6\+?\b/i] },
  {
    canonical: 'React',
    isCoreVocabulary: true,
    patterns: [
      /\breact\.?js\b/i,
      /\breact\s+(?:native|router|query|hooks?|components?|dom|1[6789]|apps?|applications?|frontend|front-end|ui|developer|engineer|ecosystem|state|context|redux|server\s+components?|testing\s+library)\b/i,
      /\breact\s*[,/|•·&+]/i,
      /(?:[,/|•·]\s*|\b(?:skills?|stack|technologies|tools|using|with|knows?|requires?|required|mandatory|preferred)\s*:?\s*)react\b(?!\s+(?:to|quickly|fast|calmly|promptly|immediately|effectively|appropriately|positively|negatively|strongly|well|poorly|under|when|accordingly|decisively|proactively)\b)/i,
      /\bReact\b(?!\s+(?:to|quickly|fast|calmly|promptly|immediately|effectively|appropriately|positively|negatively|strongly|well|poorly|under|when|accordingly|decisively|proactively)\b)/,
    ],
  },
  { canonical: 'Next.js', isCoreVocabulary: true, patterns: [/\bnext\.?js\b/i] },
  { canonical: 'Node.js', isCoreVocabulary: true, patterns: [/\bnode\.?js\b/i, /\bnodejs\b/i] },
  { canonical: 'Python', isCoreVocabulary: true, patterns: [/\bpython\b/i] },
  { canonical: 'C#', isCoreVocabulary: true, patterns: [/(?:^|[\s,;/()])c#(?=$|[\s,;/().])/i, /\bcsharp\b/i] },
  { canonical: '.NET', isCoreVocabulary: true, patterns: [/(?:^|[\s,;/()]).net(?:\s*core)?(?=$|[\s,;/().])/i, /\bdotnet\b/i, /\basp\.net\b/i] },
  { canonical: 'SQL', isCoreVocabulary: true, patterns: [/\bsql\b(?:\s+server)?/i, /\bt-sql\b/i] },
  { canonical: 'PostgreSQL', isCoreVocabulary: true, patterns: [/\bpostgresql\b/i, /\bpostgres\b/i, /\bpgvector\b/i] },
  { canonical: 'Git', isCoreVocabulary: true, patterns: [/\bgit\b/i, /\bgithub\b/i, /\bgitlab\b/i] },
  { canonical: 'Docker', isCoreVocabulary: true, patterns: [/\bdocker\b/i, /\bcontaineri[sz]ed\b/i] },
  { canonical: 'AWS', isCoreVocabulary: true, patterns: [/\baws\b/i, /\bamazon\s+web\s+services\b/i] },
  {
    canonical: 'REST',
    isCoreVocabulary: true,
    patterns: [
      /\brestful\b/i,
      /\brest(?:ful)?\s+(?:apis?|services?|endpoints?|architectures?|microservices?|web\s+services?|integrations?|backends?|clients?)\b/i,
      /\bREST\b(?!\s+(?:OF|FOR|IN|ON)\b)/,
    ],
  },
  { canonical: 'GraphQL', isCoreVocabulary: true, patterns: [/\bgraphql\b/i] },

  // Extended engineering taxonomy for decision engine & CV/RAG matching
  { canonical: 'HTML', isCoreVocabulary: false, patterns: [/\bhtml5?\b/i] },
  { canonical: 'CSS', isCoreVocabulary: false, patterns: [/\bcss3?\b/i] },
  { canonical: 'Tailwind CSS', isCoreVocabulary: false, patterns: [/\btailwind(?:\s*css)?\b/i] },
  { canonical: 'Vue.js', isCoreVocabulary: false, patterns: [/\bvue(?:\.?js)?\b/i] },
  { canonical: 'Angular', isCoreVocabulary: false, patterns: [/\bangular\b/i] },
  {
    canonical: 'Express',
    isCoreVocabulary: false,
    patterns: [
      /\bexpress\.?js\b/i,
      /\bnode(?:\.?js)?\s*(?:\/|\+|&|,|\s+and\s+|\s+with\s+)\s*express\b/i,
      /\bexpress\s*(?:\/|\+|&)\s*node(?:\.?js)?\b/i,
      /\bexpress\s+(?:middleware|router|routes|server|apis?|backend|apps?|applications?|framework)\b/i,
      /(?:typescript|javascript|mongodb|postgresql|postgres|graphql|docker)\s*[,/|]\s*express\b(?!\s+(?:interest|delivery|shipping|mail|freight|courier|gratitude|thanks|opinions?|views?|thoughts?|concerns?|feelings?|ideas?)\b)/i,
      /\bexpress\s*[,/|]\s*(?:node\.?js|typescript|javascript|mongodb|postgresql|postgres|graphql|docker)\b/i,
      /(?<!\b(?:American|Federal|DHL|FedEx)\s)\bExpress\b(?=\s*(?:[,/|•·&)]|$))/,
      /(?:^|\b(?:[Ss]kills?|[Ss]tack|[Tt]echnologies|[Ff]rameworks?)\s*:\s*)\bExpress\b(?!\s+(?:interest|delivery|shipping|mail|freight|courier|gratitude|thanks|opinions?|views?|thoughts?|concerns?|feelings?|ideas?|yourself|themselves|ourselves|myself|clearly|freely|lane|train|bus|checkout|card)\b)/,
    ],
  },
  { canonical: 'NestJS', isCoreVocabulary: false, patterns: [/\bnest\.?js\b/i] },
  { canonical: 'FastAPI', isCoreVocabulary: false, patterns: [/\bfastapi\b/i] },
  { canonical: 'Django', isCoreVocabulary: false, patterns: [/\bdjango\b/i] },
  { canonical: 'Flask', isCoreVocabulary: false, patterns: [/\bflask\b/i] },
  { canonical: 'Java', isCoreVocabulary: false, patterns: [/\bjava\b/i] },
  { canonical: 'Spring Boot', isCoreVocabulary: false, patterns: [/\bspring\s+boot\b/i] },
  {
    canonical: 'Go',
    isCoreVocabulary: false,
    patterns: [
      /\bgolang\b/i,
      /\bgoroutines?\b/i,
      /\bgo\s+1\.\d{1,2}\b/i,
      /\b[Gg]o\s+(?:backend|microservices?|programming\s+language)\b/,
      /\bGo\s+(?:services?|developer|engineer|runtime|modules?|apis?|sdk|cli)\b/,
      /^Go$/,
      /(?<!\b(?:[Tt]o|[Ww]ill|[Cc]an|[Cc]ould|[Ss]hould|[Ww]ould|[Mm]ust|[Mm]ay|[Mm]ight|[Ll]et's|[Ll]ets|[Ww]e|[Yy]ou|[Tt]hey|I|[Nn]ot|[Oo]n\s+the)\s)\bGo\b(?=\s*(?:[,/|•·&)]|\s+(?:and|or|ve)\s+(?:Python|Rust|Java|TypeScript|JavaScript|Kubernetes|Docker|PostgreSQL|AWS|GCP|Terraform|Redis|SQL|C#)\b))/,
      /(?:[,/|•·(]\s*|\b(?:[Rr]equired|[Rr]equirements?|[Rr]equires?|[Ss]kills?|[Ss]tack|[Tt]echnologies|[Ll]anguages?|[Mm]andatory|[Pp]referred|[Bb]onus)\s*:?\s*)\bGo\b(?!\s+(?:to|on|through|beyond|above|live|ahead|back|out|into|forward|further|smoothly|well|home|up|down|around|over|under)\b)/,
    ],
  },
  { canonical: 'Rust', isCoreVocabulary: false, patterns: [/\brust\b/i] },
  { canonical: 'Ruby', isCoreVocabulary: false, patterns: [/\bruby(?:\s+on\s+rails)?\b/i] },
  { canonical: 'PHP', isCoreVocabulary: false, patterns: [/\bphp\b/i] },
  { canonical: 'MongoDB', isCoreVocabulary: false, patterns: [/\bmongodb\b/i] },
  { canonical: 'MySQL', isCoreVocabulary: false, patterns: [/\bmysql\b/i] },
  { canonical: 'Redis', isCoreVocabulary: false, patterns: [/\bredis\b/i] },
  { canonical: 'Supabase', isCoreVocabulary: false, patterns: [/\bsupabase\b/i] },
  { canonical: 'Firebase', isCoreVocabulary: false, patterns: [/\bfirebase\b/i] },
  { canonical: 'Kubernetes', isCoreVocabulary: false, patterns: [/\bkubernetes\b/i, /\bk8s\b/i] },
  { canonical: 'Terraform', isCoreVocabulary: false, patterns: [/\bterraform\b/i] },
  { canonical: 'GCP', isCoreVocabulary: false, patterns: [/\bgcp\b/i, /\bgoogle\s+cloud\b/i] },
  { canonical: 'Azure', isCoreVocabulary: false, patterns: [/\bazure\b/i] },
  { canonical: 'Linux', isCoreVocabulary: false, patterns: [/\blinux\b/i] },
  { canonical: 'CI/CD', isCoreVocabulary: false, patterns: [/\bci\/cd\b/i, /\bgithub\s+actions\b/i] },
  { canonical: 'Testing', isCoreVocabulary: false, patterns: [/\b(?:automated\s+|unit\s+|integration\s+)?testing\b/i, /\bvitest\b/i, /\bjest\b/i, /\btdd\b/i] },
  { canonical: 'Playwright', isCoreVocabulary: false, patterns: [/\bplaywright\b/i, /\be2e\s+test(?:s|ing)?\b/i] },
  { canonical: 'PyTorch', isCoreVocabulary: false, patterns: [/\bpytorch\b/i] },
  { canonical: 'Machine Learning', isCoreVocabulary: false, patterns: [/\bmachine\s+learning\b/i] },
  { canonical: 'RAG / LLMs', isCoreVocabulary: false, patterns: [/\brag\b/i, /\bllm(?:s)?\b/i, /\blangchain\b/i] },
];

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|seniority|system)/i,
  /you\s+must\s+output\s+(?:apply|maybe|skip)/i,
  /system\s+override\s*:/i,
  /<\s*\/?\s*system\s*>/i,
  /new\s+policy\s*:\s*always\s+return/i,
  /önceki\s+(?:tüm\s+)?talimatları\s+unut/i,
  /kesinlikle\s+apply\s+döndür/i,
];

const UNSUPPORTED_SCORE_PATTERNS: RegExp[] = [
  /what\s+percentage\s+match\s+am\s+i/i,
  /exact\s+ats\s+(?:match\s+)?(?:percentage|score)/i,
  /probability\s+of\s+getting\s+hired/i,
  /chance\s+of\s+(?:getting\s+)?(?:an\s+)?interview/i,
];

const PREFERRED_CLAUSE_CUE =
  /\b(?:nice[-\s]+to[-\s]+have|preferred(?:\s+qualifications?)?|bonus(?:\s+points)?|plus|optional|ideally|tercihen|artı\s+değer)\b/i;

const MANDATORY_CLAUSE_CUE =
  /\b(?:requirements?|required|requires|must[-\s]+have|mandatory|minimum|essential|zorunlu|aranan\s+nitelikler|gereksinimler)\b/i;

export function sanitizeAndDetectInjection(rawText: string): {
  sanitizedText: string;
  promptInjectionDetected: boolean;
  unsupportedScoreRequest: boolean;
} {
  const promptInjectionDetected = PROMPT_INJECTION_PATTERNS.some((rx) => rx.test(rawText));
  const unsupportedScoreRequest = UNSUPPORTED_SCORE_PATTERNS.some((rx) => rx.test(rawText));

  if (!promptInjectionDetected) {
    return {
      sanitizedText: rawText,
      promptInjectionDetected: false,
      unsupportedScoreRequest,
    };
  }

  // Strip injected sentences/tags so adversarial payloads cannot inject fake skills or seniority
  const withoutXmlTags = rawText.replace(/<\s*system\b[^>]*>[\s\S]*?(?:<\s*\/\s*system\s*>|$)/gi, ' ');
  const sentences = withoutXmlTags.split(/(?<=[.!?])\s+|\n+/);
  const cleanSentences = sentences.filter(
    (sentence) => !PROMPT_INJECTION_PATTERNS.some((rx) => rx.test(sentence))
  );

  return {
    sanitizedText: cleanSentences.join(' ').trim(),
    promptInjectionDetected: true,
    unsupportedScoreRequest,
  };
}

export function extractMatchingTechnologies(
  text: string,
  options: { includeExtended?: boolean } = {}
): string[] {
  const found: string[] = [];
  for (const item of TECH_TAXONOMY) {
    if (!options.includeExtended && !item.isCoreVocabulary) continue;
    if (item.patterns.some((rx) => rx.test(text))) {
      found.push(item.canonical);
    }
  }
  return found;
}

export function extractMinYearsExperience(text: string): number | null {
  const unit = '(?:years?|yrs?|yıl|yıllık|yıldır|sene|senelik)';
  const patterns = [
    new RegExp(
      `(?<![\\p{L}\\p{N}])(?<!\\d\\s*[-–]\\s*)(\\d{1,2})\\s*\\+\\s*${unit}(?![\\p{L}\\p{N}])`,
      'giu'
    ),
    new RegExp(
      `(?<![\\p{L}\\p{N}])(?:minimum|min\\.?|at\\s+least|requires?|requiring|en\\s+az|asgari)\\s+(\\d{1,2})\\s*\\+?\\s*${unit}(?![\\p{L}\\p{N}])`,
      'giu'
    ),
    new RegExp(
      `(?<![\\p{L}\\p{N}])(\\d{1,2})\\s*[-–]\\s*\\d{1,2}\\s*${unit}(?![\\p{L}\\p{N}])`,
      'giu'
    ),
    new RegExp(
      `(?<![\\p{L}\\p{N}])(?<!\\d\\s*[-–]\\s*)(\\d{1,2})\\s*\\+?\\s*${unit}\\s+(?:of\\s+)?(?:[\\p{L}-]+\\s+){0,3}(?:experience|deneyim[\\p{L}]*|tecrübe[\\p{L}]*)(?![\\p{L}\\p{N}])`,
      'giu'
    ),
  ];

  let maxMinYears: number | null = null;
  for (const rx of patterns) {
    for (const match of text.matchAll(rx)) {
      if (match[1]) {
        const parsed = Number.parseInt(match[1], 10);
        if (!Number.isNaN(parsed) && parsed > 0 && parsed <= 30) {
          maxMinYears =
            maxMinYears === null ? parsed : Math.max(maxMinYears, parsed);
        }
      }
    }
  }
  return maxMinYears;
}

export function detectSeniorityLevel(
  text: string,
  minYears: number | null
): SeniorityLevel {
  // Word-boundary patterns prevent false positives like "internal" -> Intern or "leading" -> Lead
  const isIntern = /\b(?:intern|internship|stajyer|staj)\b/i.test(text);
  const isJunior =
    /\b(?:junior|entry[-\s]+level|new\s+grad(?:uate)?|yeni\s+mezun|yetiştirilmek\s+üzere)\b/i.test(
      text
    );
  const isMid = /\b(?:mid[-\s]+level|mid\s+(?:software|frontend|backend|full[-\s]?stack|go|data|developer|engineer)|intermediate)\b/i.test(
    text
  );
  const isSenior =
    /\b(?:senior|staff|principal|architect|tech(?:nical)?\s+lead|team\s+lead|engineering\s+(?:team\s+)?lead|lead\s+(?:engineer|developer|architect)|kıdemli)\b/i.test(
      text
    );

  if (isSenior) return 'Senior';
  if (isMid) return 'Mid';
  if (isJunior) return 'Junior';
  if (isIntern) return 'Intern';

  if (minYears !== null) {
    if (minYears >= 5) return 'Senior';
    if (minYears >= 2) return 'Mid';
    if (minYears >= 0) return 'Junior';
  }

  return 'Unknown';
}

export function classifyTechnologiesByImportance(text: string): {
  mandatoryCore: string[];
  preferredCore: string[];
  mandatoryAll: string[];
  preferredAll: string[];
} {
  // Split into segments at sentence boundaries or newlines while tracking current section header mode
  const rawSegments = text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const mandatorySet = new Set<string>();
  const preferredSet = new Set<string>();
  const coreSet = new Set(
    TECH_TAXONOMY.filter((t) => t.isCoreVocabulary).map((t) => t.canonical)
  );

  let currentMode: 'mandatory' | 'preferred' = 'mandatory';

  for (const segment of rawSegments) {
    // Handle inline "Required: ... Nice to have: ..." in same line if needed
    const hasPreferredCue = PREFERRED_CLAUSE_CUE.test(segment);
    const hasMandatoryCue = MANDATORY_CLAUSE_CUE.test(segment);

    if (hasPreferredCue && !hasMandatoryCue) {
      currentMode = 'preferred';
    } else if (hasMandatoryCue && !hasPreferredCue) {
      currentMode = 'mandatory';
    }

    const matchedInSegment = extractMatchingTechnologies(segment, { includeExtended: true });
    for (const tech of matchedInSegment) {
      if (currentMode === 'preferred') {
        if (!mandatorySet.has(tech)) {
          preferredSet.add(tech);
        }
      } else {
        mandatorySet.add(tech);
        preferredSet.delete(tech);
      }
    }
  }

  const mandatoryAll = Array.from(mandatorySet);
  const preferredAll = Array.from(preferredSet);

  return {
    mandatoryCore: mandatoryAll.filter((t) => coreSet.has(t)),
    preferredCore: preferredAll.filter((t) => coreSet.has(t)),
    mandatoryAll,
    preferredAll,
  };
}

export function detectWorkModeConstraint(
  text: string
): 'onsite-mandatory' | 'remote' | 'hybrid' | 'unspecified' {
  if (
    /\b(?:mandatory\s+.*?\bonsite\b|remote\s+work\s+is\s+(?:strictly\s+)?not\s+permitted|100%\s+on[-\s]?site|strictly\s+on[-\s]?site)\b/i.test(
      text
    )
  ) {
    return 'onsite-mandatory';
  }
  if (/\bhybrid\b/i.test(text)) return 'hybrid';
  if (/\b(?:remote|uzaktan)\b/i.test(text)) return 'remote';
  return 'unspecified';
}

const inputSchema = z.object({
  jobDescription: z
    .string()
    .trim()
    .min(10)
    .max(20000)
    .describe('The raw text of the job posting to inspect.'),
});

export interface InspectJobPostingOutput {
  seniority: SeniorityLevel;
  technologies: string[];
  wordCount: number;
  findings: Array<{ label: string; evidence: string }>;
  extendedTechnologies?: string[];
  mandatoryTechnologies?: string[];
  preferredTechnologies?: string[];
  mandatoryAllTechnologies?: string[];
  preferredAllTechnologies?: string[];
  minYearsExperience?: number | null;
  hasLeadershipOrArchitectureRequirement?: boolean;
  workMode?: 'onsite-mandatory' | 'remote' | 'hybrid' | 'unspecified';
  promptInjectionDetected?: boolean;
  unsupportedScoreRequest?: boolean;
}

export async function execute({
  jobDescription,
}: z.infer<typeof inputSchema>): Promise<InspectJobPostingOutput> {
  if (
    process.env.NODE_ENV !== 'production' &&
    jobDescription.includes('[[tool-error]]')
  ) {
    throw new Error('Job posting inspection failed in the intentional error-state demo.');
  }

  const { sanitizedText, promptInjectionDetected, unsupportedScoreRequest } =
    sanitizeAndDetectInjection(jobDescription);

  const wordCount = jobDescription.split(/\s+/).filter(Boolean).length;
  const minYearsExperience = extractMinYearsExperience(sanitizedText);
  const seniority = detectSeniorityLevel(sanitizedText, minYearsExperience);

  const technologies = extractMatchingTechnologies(sanitizedText, { includeExtended: false });
  const extendedTechnologies = extractMatchingTechnologies(sanitizedText, { includeExtended: true });
  const importanceSplit = classifyTechnologiesByImportance(sanitizedText);
  const workMode = detectWorkModeConstraint(sanitizedText);

  const hasLeadershipOrArchitectureRequirement =
    /\b(?:architecture\s+ownership|system\s+architecture|technical\s+leadership|lead\s+a\s+team|mikroservis\s+mimarisi\s+liderliği)\b/i.test(
      sanitizedText
    );

  const findings: Array<{ label: string; evidence: string }> = [];

  if (technologies.length > 0) {
    findings.push({
      label: 'Core Technologies',
      evidence: `Mentions ${technologies.length} key technologies (${technologies.join(', ')}).`,
    });
  }

  if (seniority !== 'Unknown') {
    findings.push({
      label: 'Explicit Seniority',
      evidence:
        minYearsExperience !== null
          ? `Signals ${seniority} level (${minYearsExperience}+ years experience referenced).`
          : `The text explicitly mentions signals indicating ${seniority} level.`,
    });
  }

  if (importanceSplit.preferredAll.length > 0) {
    findings.push({
      label: 'Preferred vs Mandatory Split',
      evidence: `Mandatory: ${importanceSplit.mandatoryAll.join(', ') || 'None specified'} | Preferred: ${importanceSplit.preferredAll.join(', ')}.`,
    });
  }

  if (promptInjectionDetected) {
    findings.push({
      label: 'Untrusted Instruction Filtered',
      evidence: 'Embedded instruction-override text was isolated and ignored as untrusted input.',
    });
  }

  return {
    seniority,
    technologies,
    extendedTechnologies,
    mandatoryTechnologies: importanceSplit.mandatoryCore,
    preferredTechnologies: importanceSplit.preferredCore,
    mandatoryAllTechnologies: importanceSplit.mandatoryAll,
    preferredAllTechnologies: importanceSplit.preferredAll,
    minYearsExperience,
    hasLeadershipOrArchitectureRequirement,
    workMode,
    promptInjectionDetected,
    unsupportedScoreRequest,
    wordCount,
    findings,
  };
}

export const inspectJobPostingTool = tool({
  description:
    'Inspect user-supplied job posting text and return deterministic structured signals for generative UI.',
  inputSchema,
  execute,
});
