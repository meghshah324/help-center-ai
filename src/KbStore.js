import { getPineconeIndex } from "./pineconeClient.js";
import { config } from "./config.js";


export async function findKBMatches(vector) {
  const index = getPineconeIndex(config.pinecone.kbIndex);
  const namespace = index.namespace("default");

  // console.log(`[KBStore] Querying KB index: "${config.pinecone.kbIndex}" (topK: 10)...`);

  let results;
  try {
    results = await namespace.query({
      vector,
      topK: 10,
      includeMetadata: true,
    });
  } catch (err) {
    throw new Error(`[KBStore] Pinecone query failed: ${err.message}`);
  }

  if (!results || !results.matches || results.matches.length === 0) {
    // console.log(`[KBStore] KB index returned no matches.`);
    return [];
  }

  // Sort and pick the single best match
  const matches = results.matches.sort((a, b) => b.score - a.score);
  // console.log(`[KBStore] Retrieved ${matches.length} matches`);

  const best = matches[0];

  if (!best) {
    // console.log(`[KBStore] No matches found`);
    return [];
  }

  // Build the single best result
  const bestMatch = {
    articleId: best.id,
    score: parseFloat(best.score.toFixed(4)),
    title: best.metadata?.title || null,
    section: best.metadata?.section || null,
    subsection: best.metadata?.subsection || null,
  };

  // console.log(`[KBStore] Best match → articleId: ${bestMatch.articleId}, score: ${bestMatch.score}, title: "${bestMatch.title}"`);

  return [bestMatch];
}