export const MEDIA_FILE_BYTES = 3_000_000_000;
export const PROJECT_MEDIA_BYTES = 25_000_000_000;
export const ACCOUNT_MEDIA_BYTES = 500_000_000_000;
export const ACCOUNT_PROJECTS = 150;
export const SINGLE_UPLOAD_BYTES = 96 * 1024 ** 2;
export const UPLOAD_PART_BYTES = 32 * 1024 ** 2;

export const FILE_STORAGE_ERROR = "Choose media no larger than 3 GB.";
export const PROJECT_STORAGE_ERROR = "An edit can store up to 25 GB of source media.";
export const ACCOUNT_STORAGE_ERROR = "Your account has reached its 500 GB private cloud limit.";
export const PROJECT_COUNT_ERROR = "Your account has reached its 150 saved edits limit.";

/** Older projects may omit file sizes. Count each known original only once. */
export function projectMediaBytes(sources) {
  const known = new Map();
  for (const { id, bytes } of sources) {
    if (Number.isSafeInteger(bytes) && bytes > 0)
      known.set(id, Math.max(known.get(id) ?? 0, bytes));
  }
  return [...known.values()].reduce((sum, bytes) => sum + bytes, 0);
}
