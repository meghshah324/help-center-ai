import "dotenv/config";

const config = {
  openai: {
    apiKey: process.env.OPENAI_API_KEY,
    embeddingModel: "text-embedding-3-small",
    chatModel: "gpt-4o-mini",
  },
  pinecone: {
    apiKey: process.env.PINECONE_API_KEY,
    ticketIndex: process.env.PINECONE_INDEX_TICKETS || "ticket-embeddings",
    kbIndex: process.env.PINECONE_INDEX_KB || "help-center-kb"
  },
  thresholds: {
    duplicate: parseFloat(process.env.DUPLICATE_THRESHOLD || "0.88"),
    kb: parseFloat(process.env.KB_THRESHOLD || "0.5"),
  },
  output: {
    filePath: "./output.json",
  },
};

function validateConfig() {
  const required = [
    ["OPENAI_API_KEY", config.openai.apiKey],
    ["PINECONE_API_KEY", config.pinecone.apiKey],
  ];

  const missing = required
    .filter(([, val]) => !val)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}\n` +
        `Please copy .env.example to .env and fill in the values.`
    );
  }
}

export { config, validateConfig };