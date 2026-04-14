import { getPineconeIndex } from "./pineconeClient.js";
import { config } from "./config.js";

export const checkDuplicate = async (vector, currentTicketId) => {
  const index = getPineconeIndex(config.pinecone.ticketIndex);
  // console.log(`[TicketStore] Checking for duplicates (ticket ID: ${currentTicketId})...`);

  let results;
  try {
    results = await index.query({
      vector,
      topK: 5,
      includeMetadata: false,
    });
  } catch (error) {
    // console.error(
    //   `[TicketStore] Error occurred while checking for duplicates (ticket ID: ${currentTicketId}):`,
    //   error
    // );
    return { isDuplicate: false, matchedTicketId: null, score: null };
  }

  if (!results || !results.matches || results.matches.length === 0) {
    // console.log(`[TicketStore] Ticket DB is empty → not a duplicate`);
    return { isDuplicate: false, matchedTicketId: null, score: null };
  }

  // Get best non-self match
  const match = results.matches
    .filter((m) => m.id !== currentTicketId)
    .sort((a, b) => b.score - a.score)[0];

  if (!match) {
    // console.log(`[TicketStore] Only self-match found → not a duplicate`);
    return { isDuplicate: false, matchedTicketId: null, score: null };
  }

  const score = match.score;
  const threshold = config.thresholds.duplicate;

  if (score >= threshold) {
    // console.log(
    //   `[TicketStore] ⚠️ Duplicate detected → matched: ${match.id} | score: ${score.toFixed(4)} | threshold: ${threshold}`
    // );
    return { isDuplicate: true, matchedTicketId: match.id, score };
  }

  // console.log(`[TicketStore] Score below threshold → not a duplicate`);
  return { isDuplicate: false, matchedTicketId: null, score };
};

export const storeTicketEmbedding = async (ticketId, vector, summary) => {

    const index = getPineconeIndex(config.pinecone.ticketIndex);
    // console.log(`[TicketStore] Storing embedding for ticket ID: ${ticketId}...`);

    try {
        await index.upsert([
            {
                id: ticketId,
                values: vector,
                metadata: {
                    ticket_id: ticketId,
                    query: summary.query,
                    solution: summary.solution,
                },
            }
        ]);

        // console.log(`[TicketStore] ✅ Stored: ${ticketId}`);


    } catch (error) {
        throw new Error(
            `[TicketStore] Failed to store embedding for ${ticketId}: ${error.message}`
        );
    }

}