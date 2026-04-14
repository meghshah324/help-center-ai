// ─────────────────────────────────────────────
//  Logger
//
//  ONLY writes to console — no file output here.
//  All file output is handled exclusively by
//  saveResult() in pipeline.js so there is one
//  writer, one file, no duplicates, no .jsonl
// ─────────────────────────────────────────────

export const STATUS = {
  DUPLICATE_TICKET          : "DUPLICATE_TICKET",
  VAGUE_TICKET              : "VAGUE_TICKET",
  KB_CORRECT                : "KB_CORRECT",
  KB_NEEDS_UPDATE           : "KB_NEEDS_UPDATE",
  KB_MISSING_CREATE_ARTICLE : "KB_MISSING_CREATE_ARTICLE",
};

// Human-readable label for each status
const STATUS_LABEL = {
  DUPLICATE_TICKET          : "🔁 Duplicate",
  VAGUE_TICKET              : "🌫  Vague",
  KB_CORRECT                : "✅ Correct",
  KB_NEEDS_UPDATE           : "⚠️  Needs Update",
  KB_MISSING_CREATE_ARTICLE : "❌ KB Missing",
};

/**
 * Log a ticket result to console only.
 * Does NOT write to any file.
 *
 * @param {string} ticketId
 * @param {string} status  — must be one of STATUS values
 */
export function logResult(ticketId, status) {
  if (!Object.values(STATUS).includes(status)) {
    throw new Error(`[Logger] Invalid status: "${status}"`);
  }

  const label = STATUS_LABEL[status] ?? status;
  // console.log(`[Logger] ${label} — ${ticketId}`);
}