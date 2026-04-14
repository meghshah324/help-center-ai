import { config } from "./config.js";
import { OpenAIEmbeddings } from "@langchain/openai";

const embeddings = new OpenAIEmbeddings({
  openAIApiKey: config.openai.apiKey,
  modelName: config.openai.embeddingModel,
});

const buildEmbeddingText = (summary) => {
  return `Query: ${summary.query}\nSolution: ${summary.solution}`;
};

export const createEmbedding = async (summary) => {
  const text = buildEmbeddingText(summary);
  // console.log(`[Embedder] Embedding text:\n           "${text}"`);

  try {
    const vector = await embeddings.embedQuery(text);
    // console.log(`[Embedder] ✅ Vector created (${vector.length} dimensions)`);
    return vector;
  } catch (err) {
    throw new Error(`[Embedder] Failed to create embedding: ${err.message}`);
  }
};


