import React from 'react';
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import {
  MAX_RESUME_FILE_BYTES,
  ResumeValidationError,
  parseResumeDocument,
} from '@/lib/cv/document-parser';
import { POST as parseCvPost } from '@/app/api/cv/parse/route';
import ProfileIntelligencePage from '@/app/profile/page';

describe('Paket 4.4 — App-Wide Error/Not-Found Screens & 4 MB CV Upload Limit', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    cleanup();
  });

  test('1. App-wide src/app/error.tsx renders accessible recovery UI and invokes retry/reset callback', async () => {
    const mod = await import('@/app/error');
    const GlobalAppError = mod.default;
    const retrySpy = vi.fn();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <GlobalAppError
        error={Object.assign(new Error('Unexpected render crash'), {
          digest: 'err_digest_42',
        })}
        retry={retrySpy}
        reset={retrySpy}
      />
    );

    expect(
      screen.getByRole('heading', { name: /Something went wrong/i })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Try again/i }));
    expect(retrySpy).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('link', { name: /Return to Dashboard|Return to Home/i })
    ).toHaveAttribute('href', '/');

    consoleSpy.mockRestore();
  });

  test('2. App-wide src/app/not-found.tsx renders 404 heading and navigation link back to Dashboard', async () => {
    const mod = await import('@/app/not-found');
    const NotFoundPage = mod.default;

    render(<NotFoundPage />);

    expect(
      screen.getByRole('heading', { name: /Page not found|404/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Return to Dashboard|Return to Home/i })
    ).toHaveAttribute('href', '/');
  });

  test('3. Server CV parser and /api/cv/parse enforce a 4 MB maximum file size (rejecting 4.2 MB files)', async () => {
    expect(MAX_RESUME_FILE_BYTES).toBe(4 * 1024 * 1024);

    const bytes4_2MB = new Uint8Array(Math.floor(4.2 * 1024 * 1024));
    // Give valid %PDF- magic header so only size check triggers
    bytes4_2MB.set([0x25, 0x50, 0x44, 0x46, 0x2d], 0);

    await expect(
      parseResumeDocument({
        sourceType: 'pdf',
        fileName: 'large-cv.pdf',
        fileBytes: bytes4_2MB,
      })
    ).rejects.toThrow(ResumeValidationError);

    await expect(
      parseResumeDocument({
        sourceType: 'pdf',
        fileName: 'large-cv.pdf',
        fileBytes: bytes4_2MB,
      })
    ).rejects.toThrow(/4 MB/i);

    const boundary = '----HitAiTestBoundary7MA4YWxkTrZu0gW';
    const encoder = new TextEncoder();
    const preamble = encoder.encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="large-cv.pdf"\r\nContent-Type: application/pdf\r\n\r\n`
    );
    const epilogue = encoder.encode(`\r\n--${boundary}--\r\n`);
    const multipartBody = new Uint8Array(
      preamble.byteLength + bytes4_2MB.byteLength + epilogue.byteLength
    );
    multipartBody.set(preamble, 0);
    multipartBody.set(bytes4_2MB, preamble.byteLength);
    multipartBody.set(epilogue, preamble.byteLength + bytes4_2MB.byteLength);

    const req = new Request('http://localhost:3000/api/cv/parse', {
      method: 'POST',
      headers: {
        'x-forwarded-for': '203.0.113.211',
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      body: multipartBody,
    });
    const res = await parseCvPost(req);
    expect(res.status).toBe(413);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toMatch(/4 MB/i);
  });

  test('4. Browser Profile page blocks >4 MB CV files before sending any network request to /api/cv/parse', () => {
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;

    render(<ProfileIntelligencePage />);

    const bytes4_2MB = new Uint8Array(Math.floor(4.2 * 1024 * 1024));
    const oversizedFile = new File([bytes4_2MB], 'portfolio-cv.pdf', {
      type: 'application/pdf',
    });

    const fileInput = screen.getByLabelText(/Upload PDF or DOCX Resume/i);
    fireEvent.change(fileInput, {
      target: { files: [oversizedFile] },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Parse & Extract Facts/i })
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/4 MB/i);
  });
});
