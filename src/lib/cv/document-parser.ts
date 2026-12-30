import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import type { ResumeSourceType } from '@/types';

import {
  MAX_RESUME_FILE_BYTES,
  MAX_RESUME_TEXT_CHARS,
} from './constants';

export { MAX_RESUME_FILE_BYTES, MAX_RESUME_TEXT_CHARS };

export class ResumeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResumeValidationError';
  }
}

export interface ParseResumeInput {
  sourceType: ResumeSourceType;
  rawText?: string;
  fileName?: string;
  fileBytes?: Uint8Array;
}

export interface ParsedResumeDocument {
  sourceType: ResumeSourceType;
  fileName?: string;
  cleanText: string;
  wordCount: number;
  charCount: number;
}

function normalizeResumeText(raw: string): string {
  return raw
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  // %PDF- -> 0x25 0x50 0x44 0x46 0x2D
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

function hasZipDocxMagicHeader(bytes: Uint8Array): boolean {
  // PK\x03\x04 -> 0x50 0x4B 0x03 0x04
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export async function parseResumeDocument(
  input: ParseResumeInput
): Promise<ParsedResumeDocument> {
  let extractedText = '';

  if (input.sourceType === 'text') {
    if (!input.rawText || !input.rawText.trim()) {
      throw new ResumeValidationError('Resume text cannot be empty.');
    }
    if (input.rawText.length > MAX_RESUME_TEXT_CHARS) {
      throw new ResumeValidationError(
        `Resume text exceeds maximum allowed length of ${MAX_RESUME_TEXT_CHARS} characters.`
      );
    }
    extractedText = input.rawText;
  } else {
    if (!input.fileBytes || input.fileBytes.byteLength === 0) {
      throw new ResumeValidationError('Uploaded resume file is empty.');
    }
    if (input.fileBytes.byteLength > MAX_RESUME_FILE_BYTES) {
      throw new ResumeValidationError(
        'Uploaded resume file exceeds the 4 MB security size limit.'
      );
    }

    if (input.sourceType === 'pdf') {
      if (!hasPdfMagicHeader(input.fileBytes)) {
        throw new ResumeValidationError(
          'Invalid PDF file: missing %PDF- file signature.'
        );
      }
      try {
        // Clone Uint8Array so PDF.js worker transfer cannot detach caller buffer
        const copy = new Uint8Array(input.fileBytes);
        const pdfResult = await extractText(copy, { mergePages: true });
        extractedText = Array.isArray(pdfResult.text)
          ? pdfResult.text.join('\n')
          : pdfResult.text;
      } catch {
        throw new ResumeValidationError(
          'Could not extract readable text from the PDF file. Try uploading a text-based PDF or DOCX, or paste your CV text.'
        );
      }
    } else if (input.sourceType === 'docx') {
      if (!hasZipDocxMagicHeader(input.fileBytes)) {
        throw new ResumeValidationError(
          'Invalid DOCX file: missing OpenXML archive signature.'
        );
      }
      try {
        const buffer = Buffer.from(input.fileBytes);
        const docxResult = await mammoth.extractRawText({ buffer });
        extractedText = docxResult.value;
      } catch {
        throw new ResumeValidationError(
          'Could not extract text from the DOCX file. Please verify the file is a valid Word (.docx) document.'
        );
      }
    } else {
      throw new ResumeValidationError('Unsupported resume document format.');
    }
  }

  const cleanText = normalizeResumeText(extractedText);
  if (cleanText.length < 15) {
    throw new ResumeValidationError(
      'Extracted resume text is too short to analyze (minimum 15 characters).'
    );
  }
  if (cleanText.length > MAX_RESUME_TEXT_CHARS) {
    throw new ResumeValidationError(
      `Extracted resume text exceeds ${MAX_RESUME_TEXT_CHARS} characters.`
    );
  }

  const wordCount = cleanText.split(/\s+/).filter(Boolean).length;
  return {
    sourceType: input.sourceType,
    fileName: input.fileName,
    cleanText,
    wordCount,
    charCount: cleanText.length,
  };
}
