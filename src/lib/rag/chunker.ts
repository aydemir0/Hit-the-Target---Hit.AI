import { extractMatchingTechnologies } from '@/lib/ai/tools/inspect-job-posting';
import { generateDeterministicEmbedding } from './embeddings';

export interface IndexedResumeChunk {
  id: string;
  userId: string;
  resumeId: string;
  versionNumber: number;
  chunkIndex: number;
  section: string;
  content: string;
  tokenCount: number;
  technologies: string[];
  embedding: number[];
}

const SECTION_HEADING_RX =
  /^(?:professional\s+)?(summary|profile|about|skills|technologies|tech\s+stack|experience|work\s+experience|professional\s+experience|employment|projects|portfolio|education|certifications|özet|yetenekler|deneyim|projeler|eğitim)\s*:?$/i;

export function chunkResumeDocument(params: {
  userId: string;
  resumeId: string;
  versionNumber: number;
  rawText: string;
  maxWordsPerChunk?: number;
  overlapWords?: number;
}): IndexedResumeChunk[] {
  const {
    userId,
    resumeId,
    versionNumber,
    rawText,
    maxWordsPerChunk = 110,
    overlapWords = 20,
  } = params;

  if (!userId || !userId.trim()) {
    throw new Error('userId is required when chunking candidate documents.');
  }

  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const sectionBlocks: Array<{ section: string; lines: string[] }> = [];
  let currentSection = 'Overview';
  let buffer: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(SECTION_HEADING_RX);
    if (headingMatch) {
      if (buffer.length > 0) {
        sectionBlocks.push({ section: currentSection, lines: buffer });
        buffer = [];
      }
      currentSection =
        headingMatch[1]!.charAt(0).toUpperCase() + headingMatch[1]!.slice(1);
      continue;
    }
    buffer.push(line);
  }
  if (buffer.length > 0) {
    sectionBlocks.push({ section: currentSection, lines: buffer });
  }

  const chunks: IndexedResumeChunk[] = [];
  let chunkIndex = 0;

  for (const block of sectionBlocks) {
    const blockText = block.lines.join('\n');
    const words = blockText.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;

    if (words.length <= maxWordsPerChunk) {
      const content = blockText.trim();
      chunks.push({
        id: `${resumeId}-chunk-${chunkIndex}`,
        userId,
        resumeId,
        versionNumber,
        chunkIndex,
        section: block.section,
        content,
        tokenCount: Math.ceil(content.length / 4),
        technologies: extractMatchingTechnologies(content, { includeExtended: true }),
        embedding: generateDeterministicEmbedding(`${block.section}: ${content}`),
      });
      chunkIndex += 1;
      continue;
    }

    const step = Math.max(20, maxWordsPerChunk - overlapWords);
    for (let start = 0; start < words.length; start += step) {
      const slice = words.slice(start, start + maxWordsPerChunk).join(' ').trim();
      if (!slice) continue;
      chunks.push({
        id: `${resumeId}-chunk-${chunkIndex}`,
        userId,
        resumeId,
        versionNumber,
        chunkIndex,
        section: block.section,
        content: slice,
        tokenCount: Math.ceil(slice.length / 4),
        technologies: extractMatchingTechnologies(slice, { includeExtended: true }),
        embedding: generateDeterministicEmbedding(`${block.section}: ${slice}`),
      });
      chunkIndex += 1;
      if (start + maxWordsPerChunk >= words.length) break;
    }
  }

  return chunks;
}
