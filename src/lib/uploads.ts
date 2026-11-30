// Upload size rules shared by the browser and the server.
// "MB" means 1,000,000 bytes, as Supabase Storage counts it: a bucket limit of "50MB" refuses anything over
// 50,000,000 bytes. Counting 1024 × 1024 here would let a 51 MB file pass our check and then fail in storage.

export const DEFAULT_MAX_UPLOAD_MB = 50;
export const maxUploadBytes = (mb: number) => Math.floor(mb * 1_000_000);
/** A file size as people read it, e.g. "51.2 MB" (decimal, like macOS and Supabase). */
export const formatMb = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;
export const tooLargeMessage = (bytes: number, mb: number) =>
  `This file is ${formatMb(bytes)}, and the limit is ${mb} MB. Try a compressed copy of the PDF, or upload the chapters you need as a smaller file.`;
