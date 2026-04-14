import { ChatOpenAI } from "@langchain/openai";
import { ChatPromptTemplate } from "@langchain/core/prompts";
import { config } from "./config.js";
import { formatConversation } from "./loader.js";

export const summarizeConversion = async (conversion) => {
  const conversionText = formatConversation(conversion);

  // console.log(conversionText);

  const systemPrompt = `You are a support ticket analyst preparing data for a semantic knowledge base search system.

        Your output will be converted into embedding vectors and used to match against KB articles.
        The quality of retrieval depends heavily on how detailed and keyword-rich your summaries are.
        Vague or short summaries will result in incorrect matches.

        Extract and return ONLY a JSON object with exactly these two fields:

        - query:
            Write a detailed, information-dense description of the user's issue by combining:
                  - what the user was trying to do (intent)
                  - product name and feature name
                  - exact actions taken
                  - the problem, confusion, or failure encountered
                  - any error messages or unexpected behavior
                  - any steps the user already tried
                  - root cause if it is clearly identified

      This must be written as a complete, natural paragraph (not bullet points) and should
      include all relevant technical keywords to maximize semantic search accuracy.

      BAD:  "User cannot update email."
      GOOD: "Customer attempted to change their email address in Linear profile settings but did not realize that the update requires confirmation via links sent to both the old and new email addresses. The user did not check their inbox and assumed the change had failed or completed silently since no error message or confirmation prompt was shown."

- solution:
  Write 2–3 sentences describing the complete resolution.
  Include:
  - steps taken by the support agent
  - instructions given to the user
  - any UI paths, settings, or actions required
  - final outcome and whether the issue was resolved

  CRITICAL: Only describe a resolution if the customer explicitly confirmed
  the fix worked (e.g. "it works", "I see it", "thanks that fixed it").
  If the customer never confirmed resolution or ended still confused,
  write exactly: "UNRESOLVED"

  Focus only on the resolution. Do NOT repeat the problem details here.
      BAD:  "Agent told user to check email."
      GOOD: "Agent explained that confirmation emails are sent to both the old and new email addresses and must be verified to complete the update. The user was instructed to check both inboxes including spam folders. After confirming both emails, the email change was successfully completed."

Rules:
- Return ONLY raw JSON. No markdown, no code fences, no extra text.
- "query" must always be a non-empty string.
- "solution" must be either a descriptive resolution string OR exactly "UNRESOLVED".
- Do not invent a resolution from agent suggestions alone. Agent giving advice is NOT a resolution.
- Preserve exact product names, feature names, and technical terms as written.
- Do not invent information. Only use what is present in the conversation.
- If the conversation has no clear product, feature, or issue, return:
  {{ "query": "", "solution": "UNRESOLVED" }}`;


  const userPrompt = `Conversation:\n ${conversionText}`;

  const model = new ChatOpenAI({
    modelName: config.openai.chatModel,
    temperature: 0,
  });

  const prompt = ChatPromptTemplate.fromMessages([
    ["system", systemPrompt],
    ["human", userPrompt],
  ]);

  const chain = prompt.pipe(model);

  const responce = await chain.invoke({});

  const raw = responce.content.trim();

  let summary;
  try {
    summary = JSON.parse(raw);
  } catch {
    throw new Error(
      `[Summarizer] LLM did not return valid JSON.\nRaw response:\n${raw}`,
    );
  }

  summary.query = summary.query?.trim() ?? "";
  summary.solution = summary.solution?.trim() ?? "";

  // console.log(`[Summarizer] Summary extracted:`);
  // console.log(`             query:    ${summary.query}`);
  // console.log(`             solution: ${summary.solution}`);

  return summary;
};

