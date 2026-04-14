import { summarizeConversion } from "./summarize.js";
import { isVagueTicket } from "./classifier.js";
import { createEmbedding } from "./embedding.js";
import { checkDuplicate, storeTicketEmbedding } from "./ticketStore.js";
import { logResult, STATUS } from "./logger.js";
import { findKBMatches } from "./KbStore.js";
import { runKBFinder } from "./kbFinder.js";
import { compareWithLLM } from "./llmComparator.js";
import fs from "fs";
import path from "path";

// ─────────────────────────────────────────────
//  Output file — all results written as JSON array
// ─────────────────────────────────────────────
const OUTPUT_FILE = path.resolve("./output.json");

// ─────────────────────────────────────────────
//  LLM verdict → ticket_type label
// ─────────────────────────────────────────────
const VERDICT_TO_TYPE = {
  up_to_date: "Correct",
  needs_update: "NeedsUpdate",
  info_missing: "MissingInfo",
};

// ─────────────────────────────────────────────
//  Pipeline STATUS → ticket_type label
// ─────────────────────────────────────────────
const STATUS_TO_TYPE = {
  [STATUS.VAGUE_TICKET]: "Vague",
  [STATUS.DUPLICATE_TICKET]: "Duplicate",
};

// ─────────────────────────────────────────────
//  Read existing results from output.json
//  Returns parsed array or empty array
// ─────────────────────────────────────────────
function readExistingResults() {
  try {
    if (!fs.existsSync(OUTPUT_FILE)) return [];
    const raw = fs.readFileSync(OUTPUT_FILE, "utf-8").trim();
    if (!raw) return [];
    return JSON.parse(raw);
  } catch {
    // console.warn(`[Output] Could not parse existing output.json — starting fresh.`);
    return [];
  }
}

// ─────────────────────────────────────────────
//  Append one record to output.json
//
//  GUARD: rejects any object that doesn't have
//  both ticket_id and ticket_type — this blocks
//  KB match objects from KbStore.js leaking into
//  output.json if that module writes to same file
// ─────────────────────────────────────────────
function saveResult(record) {
  if (!record.ticket_id || !record.ticket_type) {
    // console.warn(`[Output] Rejected invalid record — missing ticket_id or ticket_type`);
    return;
  }

  try {
    const existing = readExistingResults();

    // Also filter out any previously leaked non-ticket objects on read
    const clean = existing.filter((r) => r.ticket_id && r.ticket_type);

    clean.push(record);
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(clean, null, 2), "utf-8");
    // console.log(`[Output] Saved — ticket_type: "${record.ticket_type}" | ticket_id: ${record.ticket_id}`);
  } catch (err) {
    // console.error(`[Output] Failed to save result: ${err.message}`);
  }
}

// ─────────────────────────────────────────────
//  Build output record
//
//  Every field is ALWAYS present — missing values
//  are null so every record has the same shape
//  regardless of ticket_type (Vague, Duplicate,
//  Correct, NeedsUpdate, MissingInfo)
//
//  {
//    ticket_id         : "TKT-20260321-1774098741328"
//    ticket_type       : "Correct" | "NeedsUpdate" | "MissingInfo" | "Vague" | "Duplicate"
//    category          : "Profile"                   | null
//    sub_category      : "Email address"             | null
//    subsection        : "Change your email address" | null
//    reason            : "KB already covers this."   | null
//    suggested_addition: "Add this to KB..."         | null
//    duplicate_of      : "TKT-..."                   | null
//    score             : 0.8821                      | null
//  }
// ─────────────────────────────────────────────
function buildRecord({
  ticket_id,
  ticket_type,
  category = null,
  sub_category = null,
  subsection = null,
  reason = null,
  suggested_addition = null,
  duplicate_of = null,
  score = null,
}) {
  return {
    ticket_id,
    ticket_type,
    category,
    sub_category,
    subsection,
    reason,
    suggested_addition,
    duplicate_of,
    score,
  };
}

// ─────────────────────────────────────────────
//  Main Pipeline
// ─────────────────────────────────────────────
export const processTicket = async (ticket) => {
  const { ticket_id, conversation } = ticket;

  // console.log(`\n${"─".repeat(60)}`);
  // console.log(`[Pipeline] Ticket: ${ticket_id}  (${ticket.date ?? "no date"})`);
  // console.log(`${"─".repeat(60)}`);

  // ── STEP 1: Summarize ───────────────────────────────────────────
  // console.log(`[Pipeline] Step 1 — Summarizing conversation...`);

  let summary;
  try {
    summary = await summarizeConversion(conversation);
    if (!summary.query || summary.solution === "UNRESOLVED") {
      logResult(ticket_id, STATUS.VAGUE_TICKET);
      saveResult(buildRecord({ ticket_id, ticket_type: "Vague" }));
      return;
    }
  } catch (error) {
    throw new Error(`[Pipeline] Summarization failed: ${error.message}`);
  }

  // ── STEP 2: Vague Check ─────────────────────────────────────────
  // console.log(`[Pipeline] Step 2 — Checking if ticket is vague...`);

  let vague;
  try {
    vague = await isVagueTicket(summary);
  } catch (err) {
    throw new Error(`[Pipeline] Vague check failed: ${err.message}`);
  }

  if (vague) {
    logResult(ticket_id, STATUS.VAGUE_TICKET);
    saveResult(buildRecord({
      ticket_id,
      ticket_type: STATUS_TO_TYPE[STATUS.VAGUE_TICKET],  // "Vague"
    }));
    return;
  }

  // console.log(`[Pipeline] Ticket is valid. Proceeding to embedding.`);

  // ── STEP 3: Create Embedding ────────────────────────────────────
  // console.log(`[Pipeline] Step 3 — Creating embedding...`);

  let vector;
  try {
    vector = await createEmbedding(summary);
  } catch (err) {
    throw new Error(`[Pipeline] Embedding creation failed: ${err.message}`);
  }

  // ── STEP 4: Duplicate Check ─────────────────────────────────────
  // console.log(`[Pipeline] Step 4 — Checking ticket vector DB for duplicates...`);

  let duplicateResult;
  try {
    duplicateResult = await checkDuplicate(vector, ticket_id);
  } catch (error) {
    throw new Error(`[Pipeline] Duplicate check failed: ${error.message}`);
  }

  if (duplicateResult.isDuplicate) {
    // console.log(
    //   `[Pipeline] Duplicate of: ${duplicateResult.matchedTicketId} ` +
    //   `(score: ${duplicateResult.score.toFixed(4)})`
    // );
    logResult(ticket_id, STATUS.DUPLICATE_TICKET);
    saveResult(buildRecord({
      ticket_id,
      ticket_type: STATUS_TO_TYPE[STATUS.DUPLICATE_TICKET],  // "Duplicate"
      duplicate_of: duplicateResult.matchedTicketId,
      score: duplicateResult.score,
    }));
    return;
  }

  // ── STEP 4b: Store Embedding ────────────────────────────────────
  // console.log(`[Pipeline] Step 4b — Storing embedding in ticket vector DB...`);

  try {
    await storeTicketEmbedding(ticket_id, vector, summary);
  } catch (err) {
    console.warn(`[Pipeline] Could not store embedding: ${err.message}`);
  }

  // ── STEP 5: KB Match Search ─────────────────────────────────────
  // console.log(`[Pipeline] Step 5 — Searching KB vector DB (top 10)...`);

  let kbMatches;
  try {
    kbMatches = await findKBMatches(vector);
  } catch (err) {
    throw new Error(`[Pipeline] KB search failed: ${err.message}`);
  }

  if (kbMatches.length === 0) {
    // console.log(`[Pipeline] No KB articles met the threshold — skipping.`);
    logResult(ticket_id, STATUS.KB_MISSING_CREATE_ARTICLE);
    return;
  }

  // ── STEP 6: KB Finder ───────────────────────────────────────────
  // console.log(`[Pipeline] Step 6 — Running KB Finder...`);

  const bestMatch = kbMatches[0];

  // console.log(bestMatch);

  // console.log(`[Pipeline] Best KB match — "${bestMatch.title}" (score: ${bestMatch.score})`);

  const finalRecord = {
    ticket_id,
    kb: {
      articleId: bestMatch.articleId,
      title: bestMatch.title,
      section: bestMatch.section,
      subsection: bestMatch.subsection ?? null,
    },
    resolutionContent: summary.solution,
  };

  let kbFinderResult;
  try {
    kbFinderResult = runKBFinder(finalRecord);
  } catch (error) {
    // console.error(`[Pipeline] KB finder failed: ${error.message}`);
    throw new Error(`[Pipeline] KB finder failed: ${error.message}`);
  }

  if (!kbFinderResult.found) {
    // console.warn(`[Pipeline] KB content not found — missingLevel: "${kbFinderResult.missingLevel}" — skipping.`);
    // console.warn(`[Pipeline] KB content not found — missingLevel: "${kbFinderResult.missingLevel}" — skipping.`);
    return;
  }

  // console.log(`[Pipeline] KB content extracted (${kbFinderResult.extractedText.length} chars)`);

  // ── STEP 7: LLM Comparator ──────────────────────────────────────
  // console.log(`[Pipeline] Step 7 — Running LLM Comparator...`);

  let llmComparison;
  try {
    llmComparison = await compareWithLLM(finalRecord, kbFinderResult.extractedText);
  } catch (error) {
    // console.error(`[Pipeline] LLM comparison failed: ${error.message}`);
    throw new Error(`[Pipeline] LLM comparison failed: ${error.message}`);
  }

  // console.log(`[Pipeline] LLM verdict: ${llmComparison.verdict}`);

  // ── Save Final Result ────────────────────────────────────────────
  saveResult(buildRecord({
    ticket_id,
    ticket_type: VERDICT_TO_TYPE[llmComparison.verdict] ?? "Unknown",
    category: bestMatch.title,
    sub_category: bestMatch.section,
    subsection: bestMatch.subsection ?? null,
    reason: llmComparison.reason,
    suggested_addition: llmComparison.suggested_addition || null,
  }));
};