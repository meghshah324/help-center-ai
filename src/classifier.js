import { ChatOpenAI } from "@langchain/openai";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { config } from "./config.js";

const llm = new ChatOpenAI({
  openAIApiKey: config.openai.apiKey,
  modelName: config.openai.chatModel,
  temperature: 0,
  maxTokens: 10,
});

// ─────────────────────────────────────────────────────────────────
// CHAIN 1 — Vague Check
// ─────────────────────────────────────────────────────────────────

const vaguePrompt = ChatPromptTemplate.fromMessages([
  [
    "system",
    `You are a support ticket classifier.

Your task is to decide if a resolved ticket summary contains enough information
to be matched against a knowledge base article.

A ticket is VAGUE only if:
- The topic is completely unidentifiable (e.g. "something is broken", "it doesn't work")
- No feature, setting, or workflow is mentioned at all
- The summary is too short or generic to map to any KB category

A ticket is VALID if:
- A specific feature, setting, or workflow is mentioned (even vaguely)
- The resolution describes a concrete action that was taken
- The ticket could be matched to a KB article or section

IMPORTANT:
- Customer confusion is NORMAL and does NOT make a ticket vague
- Uncertainty in the summary language does NOT make a ticket vague
- A ticket that was successfully resolved is almost always VALID
- Only return VAGUE if the topic is completely unidentifiable

Respond with ONLY one word: VAGUE or VALID`,
  ],
  [
    "human",
    `Ticket summary:
query: {query}
solution: {solution}`,
  ],
]);

const vagueChain = vaguePrompt.pipe(llm).pipe(new StringOutputParser());

// ─────────────────────────────────────────────────────────────────
// Exported functions
// ─────────────────────────────────────────────────────────────────

export async function isVagueTicket(summary) {

  const query = (summary?.query || "").trim();
  const solution = (summary?.solution || "").trim();

  if (!query && !solution) {
    // console.log(`[VagueCheck] Fast-path: all fields empty → VAGUE`);
    return true;
  }

  if (query.length < 8) {
    // console.log(`[VagueCheck] Fast-path: query too short → VAGUE`);
    return true;
  }

  let verdict;

  try {
    const response = await vagueChain.invoke({
      query,
      solution,
    });

    if (typeof response === "string") {
      verdict = response;
    } else if (response?.content) {
      verdict = response.content;
    } else {
      // console.log(`[VagueCheck] Unexpected response format:`, response);
      return true; // safe fallback → treat as vague
    }

    verdict = verdict.trim().toUpperCase();
    verdict = verdict.replace(/[^A-Z]/g, "");

  } catch (err) {
    throw new Error(`[VagueCheck] LangChain chain failed: ${err.message}`);
  }

  if (!verdict) {
    // console.log(`[VagueCheck] Empty LLM response → VAGUE`);
    return true;
  }

  // console.log(`[VagueCheck] LLM verdict: ${verdict}`);

  return verdict !== "VALID";
}
