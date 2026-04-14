import "dotenv/config";
import fs from "fs";
import { validateConfig } from "./config.js";
import { loadTickets } from "./loader.js";
import { processTicket } from "./pipeline.js";

// ─────────────────────────────────────────────
//  Output file — single source of truth
//  Must match OUTPUT_FILE in pipeline.js
// ─────────────────────────────────────────────
const OUTPUT_FILE = "./output.json";

async function main() {
  console.log("🚀 Ticket Classification Pipeline Starting...\n");

  // 1. Validate config
  try {
    validateConfig();
  } catch (err) {
    console.error(`❌ Configuration error: ${err.message}`);
    process.exit(1);
  }

  // 2. Input file
  const inputFile = "src/Data/tickets.json";
  console.log(`[Main] Input file: ${inputFile}`);

  // 3. Load tickets
  let tickets;
  try {
    tickets = loadTickets(inputFile);
  } catch (err) {
    console.error(`❌ Failed to load tickets: ${err.message}`);
    process.exit(1);
  }

  // 4. Clear output.json — fresh empty array for this run
  //    Done here in index.js so pipeline.js never has to
  //    worry about stale data from previous runs
  fs.writeFileSync(OUTPUT_FILE, "[]", "utf-8");
  console.log(`[Main] Cleared output file: ${OUTPUT_FILE}\n`);

  // 5. Process each ticket one by one (strictly sequential)
  let successCount = 0;
  let errorCount   = 0;

  for (let i = 0; i < tickets.length; i++) {
    const ticket = tickets[i];
    console.log(`\n[Main] ── Ticket ${i + 1}/${tickets.length}: ${ticket.ticket_id} ──`);

    try {
      await processTicket(ticket);
      successCount++;
    } catch (err) {
      errorCount++;
      console.error(`❌ [Main] Error on ticket ${ticket.ticket_id}: ${err.message}`);
    }
  }

  // 6. Summary
  console.log(`\n${"=".repeat(60)}`);
  console.log(`Pipeline complete.`);
  console.log(`  Total    : ${tickets.length}`);
  console.log(`  OK       : ${successCount}`);
  console.log(`  Errors   : ${errorCount}`);
  console.log(`  Output   : ${OUTPUT_FILE}`);
  console.log(`${"=".repeat(60)}\n`);
}

main();