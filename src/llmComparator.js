import { ChatOpenAI } from "@langchain/openai";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { JsonOutputParser } from "@langchain/core/output_parsers";
import { config } from "./config.js";

// ─────────────────────────────────────────────
//  Valid verdict values
// ─────────────────────────────────────────────
const VALID_VERDICTS = ["up_to_date", "needs_update", "info_missing"];

// ─────────────────────────────────────────────
//  LangChain Model
//  Model    : gpt-4o (best reasoning for KB comparison)
//  Temp     : 0 → deterministic, no creative variation
//  Max tokens: 1000 → enough for verdict + reason + suggestion
// ─────────────────────────────────────────────

const model = new ChatOpenAI({
  model          : config.openai.chatModel,
  temperature    : 0,
});

// ─────────────────────────────────────────────
//  System prompt — defines the analyst role,
//  verdict options, and strict JSON-only output
// ─────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a strict Knowledge Base (KB) quality auditor.

Your task is to compare a resolved support ticket with a KB section and determine whether the KB fully reflects the real-world resolution.

You must compare:
- What EXACTLY solved the ticket (ground truth)
- What EXACTLY is written in the KB

Return ONLY valid JSON:
{{
  "verdict": "<up_to_date | needs_update | info_missing>",
  "reason": "<one precise sentence explaining the gap or match>",
  "suggested_addition": "<clear KB improvement or empty string>"
}}

────────────────────────────────────────────
🔒 STRICT DEFINITIONS (NON-NEGOTIABLE)
────────────────────────────────────────────

info_missing:
- KB has ZERO meaningful overlap with the ticket resolution
- The core issue, feature, or solution is NOT mentioned at all
- No partial steps, hints, or related instructions exist

needs_update:
- KB has PARTIAL overlap with the ticket
- Some relevant concept is mentioned
- BUT at least ONE critical step, condition, or detail is missing
- A user following ONLY the KB would likely fail or get stuck

up_to_date:
- KB FULLY covers the same issue and solution
- All critical steps from the ticket are present
- No important detail is missing

────────────────────────────────────────────
🧠 MANDATORY DECISION FLOW (STRICT ORDER)
────────────────────────────────────────────

Step 1. Extract key steps from the ticket resolution

Step 2. Check for ANY overlap with KB:
→ If NO overlap at all → return "info_missing"

Step 3. If overlap exists:
→ Are ALL critical steps present in KB?
   → YES → return "up_to_date"

Step 4. If ANY critical step is missing:
→ return "needs_update"

⚠️ IMPORTANT:
- Missing = ZERO overlap
- NeedsUpdate = PARTIAL overlap
- Never confuse these

────────────────────────────────────────────
🚫 HARD RULES (MODEL MUST FOLLOW)
────────────────────────────────────────────

- Do NOT assume KB coverage from weak similarity
- Do NOT infer missing steps as present
- Do NOT be lenient

ZERO OVERLAP TEST:
If the KB does not explicitly mention the core issue or solution → MUST be "info_missing"

CRITICAL STEP TEST:
If even ONE essential step from the resolution is missing → MUST be "needs_update"

COMPLETENESS TEST:
Only return "up_to_date" if the KB alone is sufficient to resolve the issue

────────────────────────────────────────────
⚠️ TIE BREAKER RULE
────────────────────────────────────────────

If unsure between:
- info_missing vs needs_update → choose "info_missing"
- needs_update vs up_to_date → choose "needs_update"

(Be strict, not generous)

────────────────────────────────────────────
📦 OUTPUT RULES
────────────────────────────────────────────

- Return ONLY valid JSON
- No markdown
- No extra text
- "suggested_addition":
  - MUST be actionable and ready to paste if verdict = needs_update
  - MUST be empty string for info_missing or up_to_date

────────────────────────────────────────────
🧪 EXAMPLES
────────────────────────────────────────────

Example 1:
Ticket: "User cannot export report, button crashes app"
KB: No mention of export feature

→ {{
  "verdict": "info_missing",
  "reason": "The KB does not mention the export feature or related issues",
  "suggested_addition": ""
}}

Example 2:
Ticket: "Profile photo upload fails due to popup blocker"
KB: Mentions upload but not popup issue

→ {{
  "verdict": "needs_update",
  "reason": "The KB explains photo upload but does not include popup blocker troubleshooting",
  "suggested_addition": "Add a step advising users to check and enable browser pop-ups if the upload window does not appear."
}}

Example 3:
Ticket: "Reset password steps"
KB: Fully matches steps

→ {{
  "verdict": "up_to_date",
  "reason": "The KB fully covers the password reset process including all required steps",
  "suggested_addition": ""
}}`
// ─────────────────────────────────────────────
//  Human message template
//  Uses {ticket_id}, {title}, {section},
//       {subsection_line}, {resolution}, {kb_content}
// ─────────────────────────────────────────────
const HUMAN_TEMPLATE = `RESOLVED TICKET
───────────────
Ticket ID  : {ticket_id}
Article    : {title}
Section    : {section}{subsection_line}

Resolution Content:
{resolution}

───────────────────────────────────────────────────────────────────────────────

KB SECTION CONTENT
──────────────────
{kb_content}`;

// ─────────────────────────────────────────────
//  Build the LangChain prompt template
// ─────────────────────────────────────────────
const promptTemplate = ChatPromptTemplate.fromMessages([
  ["system", SYSTEM_PROMPT],
  ["human" , HUMAN_TEMPLATE],
]);

// ─────────────────────────────────────────────
//  JSON output parser — parses LLM string → JS object
//  LangChain's JsonOutputParser handles stripping
//  accidental markdown fences automatically
// ─────────────────────────────────────────────
const outputParser = new JsonOutputParser();

// ─────────────────────────────────────────────
//  LangChain chain: prompt → model → parser
//  This is the LCEL (LangChain Expression Language) pipe
// ─────────────────────────────────────────────
const chain = promptTemplate.pipe(model).pipe(outputParser);

// ─────────────────────────────────────────────
//  MAIN EXPORT
//
//  Input:
//    ticket = {
//      ticket_id        : "TKT-20260321-1774098741328"
//      kb: {
//        title          : "Profile"
//        section        : "Email address"
//        subsection     : "Change your email address"  ← optional
//      }
//      resolutionContent: "User resolved by going to Settings → Profile..."
//    }
//    kbExtractedText = the extractedText string from kbFinder
//
//  Output:
//    {
//      verdict           : "up_to_date" | "needs_update" | "info_missing"
//      reason            : "one sentence explanation"
//      suggested_addition: "ready-to-paste KB copy or empty string"
//    }
// ─────────────────────────────────────────────
export async function compareWithLLM(ticket, kbExtractedText) {
  const { ticket_id, kb, resolutionContent } = ticket;
  const { title, section, subsection } = kb;

  // Build optional subsection line for the prompt
  const subsectionLine = subsection
    ? `\nSubsection : ${subsection}`
    : "";

  // // console.log(`[LLMComparator] Sending to OpenAI — Ticket: ${ticket_id}`);
  // // console.log(`[LLMComparator] Comparing: "${title} › ${section}${subsection ? ` › ${subsection}` : ""}"`);

  // ── Invoke the LangChain chain ──────────────
  let result;
  try {
    result = await chain.invoke({
      ticket_id      : ticket_id,
      title          : title,
      section        : section,
      subsection_line: subsectionLine,
      resolution     : resolutionContent,
      kb_content     : kbExtractedText,
    });
  } catch (err) {
    throw new Error(`[LLMComparator] OpenAI call failed: ${err.message}`);
  }

  // ── Validate verdict ────────────────────────
  if (!VALID_VERDICTS.includes(result.verdict)) {
    throw new Error(
      `[LLMComparator] Invalid verdict received: "${result.verdict}". Expected one of: ${VALID_VERDICTS.join(", ")}`
    );
  }

  // ── Validate required fields ────────────────
  if (!result.reason) {
    throw new Error(`[LLMComparator] Missing "reason" field in LLM response`);
  }

  // Normalize — ensure suggested_addition is always a string
  result.suggested_addition = result.suggested_addition ?? "";

  // console.log(`[LLMComparator] ✅ Verdict: ${result.verdict}`);
  // console.log(`[LLMComparator]    Reason : ${result.reason}`);
  if (result.suggested_addition) {
    // console.log(`[LLMComparator]    Suggest: ${result.suggested_addition}`);
  }

  // ── Return the structured result ─────────────
  // OUTPUT FORMAT:
  // {
  //   verdict: "up_to_date" | "needs_update" | "info_missing",   
  //   reason: "one sentence explanation referencing ticket vs KB content",
  //   suggested_addition: "ready-to-paste KB copy or empty string"
  // }
    
  return result;

}

