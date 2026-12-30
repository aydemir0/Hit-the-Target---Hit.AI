export const MAX_RESUME_FILE_MB = 4;
export const MAX_RESUME_FILE_BYTES = MAX_RESUME_FILE_MB * 1024 * 1024; // 4 MB (fits safely within Vercel's 4.5 MB request payload limit)
export const MAX_RESUME_TEXT_CHARS = 60_000;
