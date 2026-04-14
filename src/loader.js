import fs from "fs";
import path from "path";

export const loadTickets = (filePath) => {
  const resolved = path.resolve(filePath);

  if (!fs.existsSync(resolved)) {
    throw new Error(`Tickets file not found: ${resolved}`);
  }

  let raw;
  try {
    raw = fs.readFileSync(resolved, "utf-8");
  } catch (err) {
    throw new Error(`Failed to read tickets file: ${err.message}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Tickets file is not valid JSON: ${err.message}`);
  }

  const tickets = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.tickets)
      ? parsed.tickets
      : null;

  if (!tickets) {
    throw new Error(
      `Could not find a tickets array. ` +
        `Expected either a root array or an object with a "tickets" key.`,
    );
  }

  tickets.forEach((ticket, idx) => {
    if (!ticket.ticket_id) {
      throw new Error(`Ticket at index ${idx} is missing "ticket_id".`);
    }

    if (
      !Array.isArray(ticket.conversation) ||
      ticket.conversation.length === 0
    ) {
      throw new Error(
        `Ticket "${ticket.ticket_id}" must have a non-empty "conversation" array.`,
      );
    }

    ticket.conversation.forEach((turn, tIdx) => {
      if (!turn.role || !turn.message) {
        throw new Error(
          `Ticket "${ticket.ticket_id}", turn ${tIdx}: each entry must have "role" and "message".`,
        );
      }
    });
  });

  // console.log(
  //   `[Loader] ✅ Loaded ${tickets.length} ticket(s) from: ${resolved}`,
  // );

  if (parsed.generated_at) {
    console.log(`[Loader]    Dataset generated at: ${parsed.generated_at}`);
  }

  return tickets;
};

export function formatConversation(conversation) {
  return conversation.map((turn) => `${turn.role}: ${turn.message}`).join("\n");
}
