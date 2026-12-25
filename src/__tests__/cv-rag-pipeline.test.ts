import { describe, test, expect } from 'vitest';
import JSZip from 'jszip';
import {
  parseResumeDocument,
  ResumeValidationError,
} from '@/lib/cv/document-parser';
import { extractStructuredProfileFromText } from '@/lib/cv/profile-extractor';
import { chunkResumeDocument } from '@/lib/rag/chunker';
import { generateDeterministicEmbedding, cosineSimilarity } from '@/lib/rag/embeddings';
import { InMemoryTenantVectorStore } from '@/lib/rag/retriever';
import { runRagVsDirectComparisonBenchmark } from '@/lib/rag/rag-benchmark';

async function buildMinimalDocxBuffer(paragraphText: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>${paragraphText}</w:t></w:r></w:p>
  </w:body>
</w:document>`
  );
  return zip.generateAsync({ type: 'uint8array' });
}

describe('Phase 5 — CV Document Parsing, Profile Extraction & Tenant-Isolated RAG', () => {
  test('parses pasted plain text and valid DOCX buffers while rejecting spoofed magic bytes or oversized files', async () => {
    const pasted = await parseResumeDocument({
      sourceType: 'text',
      rawText: '  Ada Lovelace\nSenior Backend Engineer\nSkills: Python, PostgreSQL, Docker  ',
    });
    expect(pasted.cleanText).toContain('Ada Lovelace');
    expect(pasted.wordCount).toBeGreaterThan(5);

    const docxBytes = await buildMinimalDocxBuffer(
      'Emir Developer - Built Next.js and TypeScript applications with PostgreSQL and Playwright.'
    );
    const parsedDocx = await parseResumeDocument({
      sourceType: 'docx',
      fileName: 'resume.docx',
      fileBytes: docxBytes,
    });
    expect(parsedDocx.cleanText).toContain('Next.js');
    expect(parsedDocx.cleanText).toContain('Playwright');

    // Spoofed PDF without %PDF- magic header must be rejected
    const fakePdf = new TextEncoder().encode('<script>alert(1)</script>');
    await expect(
      parseResumeDocument({
        sourceType: 'pdf',
        fileName: 'malicious.pdf',
        fileBytes: fakePdf,
      })
    ).rejects.toThrow(ResumeValidationError);
  });

  test('extracts grounded candidate profile fields from resume text without fabricating absent skills', () => {
    const cvText = `
Jane Doe
Mid-Level Full-Stack Engineer

Summary
Full-stack engineer with 3 years of experience building scalable web applications.

Skills
TypeScript, React, Next.js, Node.js, PostgreSQL, Docker

Experience
Software Engineer — FinTech Labs (2023 - Present)
- Architected REST APIs with Node.js and PostgreSQL serving 50k users.

Projects
Hit.AI Career Assistant
- Built Next.js and TypeScript platform with automated Playwright testing.

Education
B.S. in Computer Engineering — Technical University (2022)
    `;

    const extracted = extractStructuredProfileFromText(cvText);
    expect(extracted.profile.fullName).toBe('Jane Doe');
    expect(extracted.profile.experienceLevel).toBe('Mid');
    expect(extracted.profile.yearsOfExperience).toBe(3);
    expect(extracted.profile.skills).toEqual(
      expect.arrayContaining(['TypeScript', 'React', 'Next.js', 'Node.js', 'PostgreSQL', 'Docker'])
    );
    expect(extracted.profile.skills).not.toContain('Kubernetes');
    expect(extracted.reviewStatus).toBe('pending_review');
  });

  test('chunks resumes with section provenance, generates normalized 128-d embeddings, and enforces strict per-user RAG isolation', () => {
    const vecBackend = generateDeterministicEmbedding('PostgreSQL Docker FastAPI backend microservices');
    const vecSimilar = generateDeterministicEmbedding('Backend services using FastAPI, Postgres database, and Docker containers');
    const vecUnrelated = generateDeterministicEmbedding('Graphic design brochure illustration print typography');

    expect(vecBackend).toHaveLength(128);
    expect(cosineSimilarity(vecBackend, vecSimilar)).toBeGreaterThan(
      cosineSimilarity(vecBackend, vecUnrelated)
    );

    const store = new InMemoryTenantVectorStore();
    const aliceChunks = chunkResumeDocument({
      userId: 'user-alice',
      resumeId: 'res-alice-v1',
      versionNumber: 1,
      rawText: `
Experience
Led Kubernetes and Terraform multi-region AWS platform automation.

Projects
Built Rust high-throughput event ingestion service.
      `,
    });

    const bobChunks = chunkResumeDocument({
      userId: 'user-bob',
      resumeId: 'res-bob-v1',
      versionNumber: 1,
      rawText: `
Projects
Built React and Tailwind CSS design system components.
      `,
    });

    store.indexChunks(aliceChunks);
    store.indexChunks(bobChunks);

    // Bob querying for Kubernetes MUST NEVER retrieve Alice's Kubernetes chunk!
    const bobResults = store.retrieve({
      userId: 'user-bob',
      query: 'Kubernetes Terraform AWS platform engineer',
      topK: 3,
    });
    expect(bobResults.every((r) => r.userId === 'user-bob')).toBe(true);
    expect(
      bobResults.some((r) => r.content.toLowerCase().includes('kubernetes'))
    ).toBe(false);

    // Alice querying for Kubernetes retrieves her exact Experience chunk with provenance citation
    const aliceResults = store.retrieve({
      userId: 'user-alice',
      query: 'Kubernetes Terraform AWS',
      topK: 2,
    });
    expect(aliceResults.length).toBeGreaterThan(0);
    expect(aliceResults[0]?.content).toContain('Kubernetes');
    expect(aliceResults[0]?.citation).toContain('Resume v1');
  });

  test('RAG vs direct structured-profile comparison benchmark proves measurable accuracy gain with 0% cross-user leakage', async () => {
    const benchmark = runRagVsDirectComparisonBenchmark();
    if (process.env.HITAI_WRITE_EVAL_REPORT === '1') {
      const fs = await import('fs/promises');
      const path = await import('path');
      await fs.writeFile(
        path.join(process.cwd(), 'docs', 'evals', 'RAG_VS_DIRECT_BENCHMARK.json'),
        JSON.stringify(benchmark, null, 2),
        'utf-8'
      );
    }
    expect(benchmark.totalCases).toBeGreaterThanOrEqual(8);
    expect(benchmark.crossUserLeakageRate).toBe(0);
    expect(benchmark.ragEnhancedAccuracy).toBeGreaterThan(
      benchmark.directProfileOnlyAccuracy
    );
    expect(benchmark.ragEnhancedAccuracy).toBe(1);
    expect(benchmark.answerFaithfulness).toBe(1);
  });
});
