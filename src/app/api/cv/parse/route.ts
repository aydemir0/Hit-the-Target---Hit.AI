import { NextResponse } from 'next/server';
import {
  MAX_RESUME_FILE_BYTES,
  ResumeValidationError,
  parseResumeDocument,
} from '@/lib/cv/document-parser';
import { extractStructuredProfileFromText } from '@/lib/cv/profile-extractor';
import { chunkResumeDocument } from '@/lib/rag/chunker';
import { checkDistributedRateLimit, getClientIp } from '@/lib/ai/ai-request-guard';
import { createCorrelationId, logStructuredEvent } from '@/lib/ai/telemetry';
import { toSafeClientErrorMessage } from '@/lib/security/redaction';
import type { ResumeSourceType } from '@/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const correlationId = createCorrelationId();
  const ip = getClientIp(req);

  const rl = await checkDistributedRateLimit(ip, 'cv-parse', 15);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: 'Too many resume parsing requests. Please wait a moment.', correlationId },
      { status: 429, headers: { 'x-correlation-id': correlationId } }
    );
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    let sourceType: ResumeSourceType = 'text';
    let rawText: string | undefined;
    let fileName: string | undefined;
    let fileBytes: Uint8Array | undefined;

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const uploaded = formData.get('file');
      const pasted = formData.get('rawText');

      const isUploadedFile =
        typeof uploaded === 'object' &&
        uploaded !== null &&
        typeof (uploaded as Blob).size === 'number' &&
        typeof (uploaded as Blob).arrayBuffer === 'function';

      if (isUploadedFile) {
        const uploadedBlob = uploaded as File;
        if (uploadedBlob.size > MAX_RESUME_FILE_BYTES) {
          return NextResponse.json(
            { error: 'Uploaded resume exceeds 4 MB limit.', correlationId },
            { status: 413, headers: { 'x-correlation-id': correlationId } }
          );
        }
        fileName = uploadedBlob.name || 'resume';
        const lowerName = fileName.toLowerCase();
        if (lowerName.endsWith('.pdf') || uploadedBlob.type === 'application/pdf') {
          sourceType = 'pdf';
        } else if (
          lowerName.endsWith('.docx') ||
          uploadedBlob.type.includes('officedocument.wordprocessingml.document')
        ) {
          sourceType = 'docx';
        } else if (lowerName.endsWith('.txt') || uploadedBlob.type === 'text/plain') {
          sourceType = 'text';
          rawText = await uploadedBlob.text();
        } else {
          return NextResponse.json(
            {
              error: 'Unsupported file format. Upload a PDF (.pdf), Word (.docx), or plain text (.txt) resume.',
              correlationId,
            },
            { status: 400, headers: { 'x-correlation-id': correlationId } }
          );
        }

        if (sourceType !== 'text') {
          const ab = await uploadedBlob.arrayBuffer();
          fileBytes = new Uint8Array(ab);
        }
      } else if (typeof pasted === 'string') {
        sourceType = 'text';
        rawText = pasted;
      } else {
        return NextResponse.json(
          { error: 'Provide either a resume file or pasted CV text.', correlationId },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }
    } else {
      const body = (await req.json()) as {
        rawText?: string;
        userId?: string;
      };
      sourceType = 'text';
      rawText = body.rawText;
    }

    const parsedDoc = await parseResumeDocument({
      sourceType,
      rawText,
      fileName,
      fileBytes,
    });

    const extracted = extractStructuredProfileFromText(parsedDoc.cleanText);
    const previewChunks = chunkResumeDocument({
      userId: 'preview-owner',
      resumeId: 'preview',
      versionNumber: 1,
      rawText: parsedDoc.cleanText,
    }).map(({ embedding: _emb, ...meta }) => {
      void _emb;
      return meta;
    });

    return NextResponse.json(
      {
        correlationId,
        document: {
          sourceType: parsedDoc.sourceType,
          fileName: parsedDoc.fileName,
          wordCount: parsedDoc.wordCount,
          charCount: parsedDoc.charCount,
          cleanText: parsedDoc.cleanText,
        },
        extractedProfile: extracted.profile,
        reviewStatus: extracted.reviewStatus,
        extractionNotes: extracted.extractionNotes,
        truncationWarnings: extracted.truncationWarnings,
        chunksPreview: previewChunks,
      },
      { headers: { 'x-correlation-id': correlationId } }
    );
  } catch (error) {
    if (error instanceof ResumeValidationError) {
      return NextResponse.json(
        { error: error.message, correlationId },
        { status: 400, headers: { 'x-correlation-id': correlationId } }
      );
    }

    logStructuredEvent('error', 'Error parsing resume upload', {
      correlationId,
      error: toSafeClientErrorMessage(error),
    });

    return NextResponse.json(
      { error: 'Failed to process resume document safely.', correlationId },
      { status: 500, headers: { 'x-correlation-id': correlationId } }
    );
  }
}
