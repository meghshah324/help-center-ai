import fs from "fs";
import path from "path";

// ─────────────────────────────────────────────
//  Input files — update paths as needed
// ─────────────────────────────────────────────
const ACTUAL_FILE = "./metadata.json"
const PREDICTED_FILE = "./output.json";
const REPORT_FILE = "./accuracy_report.json";

// ─────────────────────────────────────────────
//  Normalize ticket_type labels so both files
//  can be compared even if they use different
//  naming conventions
//
//  Actual file uses  : "Vagueness", "Correct", "Duplicate Ticket" etc.
//  Predicted file uses: "Vague", "Correct", "Duplicate" etc.
// ─────────────────────────────────────────────
function normalizeType(raw) {
  if (!raw) return "unknown";

  const val = raw.toLowerCase().trim();

  if (val.includes("vague")) return "vague";
  if (val.includes("duplicate")) return "duplicate";
  if (val.includes("correct") || val === "up_to_date") return "correct";

  // ✅ FIX: map BOTH "needs_update" and "outdated" → same label
  if (
    val.includes("needsupdate") ||
    val.includes("needs_update") ||
    val.includes("needs update") ||
    val.includes("outdated")
  ) return "needs_update";

  if (
    val.includes("missinginfo") ||
    val.includes("missing_info") ||
    val.includes("info_missing") ||
    val.includes("missing info")
  ) return "missing_info";

  if (
    val.includes("missingarticle") ||
    val.includes("missing_article") ||
    val.includes("kb_missing") ||
    val.includes("missing article")
  ) return "missing_article";

  return val;
}

// ─────────────────────────────────────────────
//  Load and parse a JSON file safely
// ─────────────────────────────────────────────
function loadJSON(filePath) {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    console.error(`❌ File not found: ${resolved}`);
    process.exit(1);
  }
  try {
    return JSON.parse(fs.readFileSync(resolved, "utf-8"));
  } catch (err) {
    console.error(`❌ Failed to parse ${resolved}: ${err.message}`);
    process.exit(1);
  }
}

// ─────────────────────────────────────────────
//  Build a Map<ticket_id → record> for fast lookup
// ─────────────────────────────────────────────
function buildMap(records) {
  const map = new Map();

  if (!Array.isArray(records)) {
    console.warn("⚠️ Expected array but got:", typeof records);
    return map;
  }

  for (const record of records) {
    if (record.ticket_id) {
      map.set(record.ticket_id, record);
    }
  }

  return map;
}

// ─────────────────────────────────────────────
//  Main accuracy check
// ─────────────────────────────────────────────
function runAccuracyCheck() {
  console.log("─".repeat(60));
  console.log("  KB PIPELINE — ACCURACY CHECKER");
  console.log("─".repeat(60));
  console.log(`  Actual    : ${ACTUAL_FILE}`);
  console.log(`  Predicted : ${PREDICTED_FILE}`);
  console.log("─".repeat(60) + "\n");

  const actualRaw = loadJSON(ACTUAL_FILE);
  const predicted = loadJSON(PREDICTED_FILE);

  // Fix: extract array safely
  const actual = Array.isArray(actualRaw)
    ? actualRaw
    : actualRaw.tickets_meta || [];

  const actualMap = buildMap(actual);
  const predictedMap = buildMap(predicted);

  // ── Per-ticket comparison ──────────────────
  const results = [];

  let correct = 0;
  let wrong = 0;
  let missing = 0;  // in actual but not in predicted

  // Track per-class counts for detailed report
  // { className: { tp, fp, fn } }
  const classStats = {};

  const updateClass = (cls) => {
    if (!classStats[cls]) {
      classStats[cls] = { tp: 0, fp: 0, fn: 0 };
    }
  };

  for (const [ticketId, actualRecord] of actualMap.entries()) {
    const actualType = normalizeType(actualRecord.ticket_type);
    const predictedRecord = predictedMap.get(ticketId);

    updateClass(actualType);

    if (!predictedRecord) {
      // Ticket exists in actual but was not predicted at all
      missing++;
      classStats[actualType].fn++;

      results.push({
        ticket_id: ticketId,
        status: "MISSING",
        actual_type: actualRecord.ticket_type,
        predicted_type: null,
        match: false,
      });
      continue;
    }

    const predictedType = normalizeType(predictedRecord.ticket_type);
    const isMatch = actualType === predictedType;

    updateClass(predictedType);

    if (isMatch) {
      correct++;
      classStats[actualType].tp++;
    } else {
      wrong++;
      classStats[actualType].fn++;       // actual class missed
      classStats[predictedType].fp++;    // predicted class wrong
    }

    results.push({
      ticket_id: ticketId,
      status: isMatch ? "CORRECT" : "WRONG",
      actual_type: actualRecord.ticket_type,
      predicted_type: predictedRecord.ticket_type,
      normalized_actual: actualType,
      normalized_predicted: predictedType,
      match: isMatch,
    });
  }

  // ── Check for extra predictions not in actual ──
  const extraPredictions = [];
  for (const [ticketId] of predictedMap.entries()) {
    if (!actualMap.has(ticketId)) {
      extraPredictions.push(ticketId);
    }
  }

  // ── Overall metrics ────────────────────────
  const total = actualMap.size;
  const accuracy = total > 0 ? ((correct / total) * 100).toFixed(2) : "0.00";

  // ── Per-class precision, recall, F1 ────────
  const classReport = {};
  for (const [cls, stats] of Object.entries(classStats)) {
    const precision = (stats.tp + stats.fp) > 0
      ? stats.tp / (stats.tp + stats.fp)
      : 0;
    const recall = (stats.tp + stats.fn) > 0
      ? stats.tp / (stats.tp + stats.fn)
      : 0;
    const f1 = (precision + recall) > 0
      ? (2 * precision * recall) / (precision + recall)
      : 0;

    classReport[cls] = {
      precision: parseFloat(precision.toFixed(4)),
      recall: parseFloat(recall.toFixed(4)),
      f1_score: parseFloat(f1.toFixed(4)),
      tp: stats.tp,
      fp: stats.fp,
      fn: stats.fn,
    };
  }

  // ── Build final report ─────────────────────
  const report = {
    generated_at: new Date().toISOString(),
    files: {
      actual: path.resolve(ACTUAL_FILE),
      predicted: path.resolve(PREDICTED_FILE),
    },
    summary: {
      total_actual: total,
      total_predicted: predictedMap.size,
      correct: correct,
      wrong: wrong,
      missing: missing,
      extra_predictions: extraPredictions.length,
      accuracy_percent: parseFloat(accuracy),
    },
    per_class_metrics: classReport,
    ticket_results: results,
    extra_predictions: extraPredictions,
  };

  // ── Save report ────────────────────────────
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2), "utf-8");

  // ── Print to console ───────────────────────
  printReport(report);

  console.log(`\n📄 Full report saved to: ${path.resolve(REPORT_FILE)}\n`);
}

// ─────────────────────────────────────────────
//  Pretty-print report to console
// ─────────────────────────────────────────────
function printReport(report) {
  const { summary, per_class_metrics, ticket_results, extra_predictions } = report;

  // Overall summary
  console.log("══════════════════════════════════════════════════════════");
  console.log("  OVERALL ACCURACY");
  console.log("══════════════════════════════════════════════════════════");
  console.log(`  Total tickets (actual)   : ${summary.total_actual}`);
  console.log(`  Total tickets (predicted): ${summary.total_predicted}`);
  console.log(`  Correct predictions      : ${summary.correct}`);
  console.log(`  Wrong predictions        : ${summary.wrong}`);
  console.log(`  Missing (not predicted)  : ${summary.missing}`);
  console.log(`  Extra (not in actual)    : ${summary.extra_predictions}`);
  console.log(`  Accuracy                 : ${summary.accuracy_percent}%`);
  console.log("══════════════════════════════════════════════════════════\n");

  // Per-class metrics
  console.log("──────────────────────────────────────────────────────────");
  console.log("  PER CLASS METRICS");
  console.log("──────────────────────────────────────────────────────────");
  console.log(
    `  ${"Class".padEnd(20)} ${"Precision".padEnd(12)} ${"Recall".padEnd(12)} ${"F1".padEnd(10)} TP   FP   FN`
  );
  console.log("  " + "─".repeat(70));

  for (const [cls, m] of Object.entries(per_class_metrics)) {
    console.log(
      `  ${cls.padEnd(20)} ` +
      `${String(m.precision).padEnd(12)} ` +
      `${String(m.recall).padEnd(12)} ` +
      `${String(m.f1_score).padEnd(10)} ` +
      `${String(m.tp).padEnd(5)}` +
      `${String(m.fp).padEnd(5)}` +
      `${m.fn}`
    );
  }
  console.log("──────────────────────────────────────────────────────────\n");

  // Per-ticket results
  console.log("──────────────────────────────────────────────────────────");
  console.log("  PER TICKET RESULTS");
  console.log("──────────────────────────────────────────────────────────");

  for (const r of ticket_results) {
    const icon = r.status === "CORRECT" ? "✅" : r.status === "MISSING" ? "🔍" : "❌";
    const actual = r.actual_type ?? "—";
    const pred = r.predicted_type ?? "not predicted";

    if (r.status === "CORRECT") {
      console.log(`  ${icon} ${r.ticket_id}  →  ${actual}`);
    } else {
      console.log(`  ${icon} ${r.ticket_id}  →  actual: "${actual}"  |  predicted: "${pred}"`);
    }
  }

  // Extra predictions
  if (extra_predictions.length > 0) {
    console.log("\n  Extra predictions (ticket_id in output but not in actual):");
    for (const id of extra_predictions) {
      console.log(`    ⚠  ${id}`);
    }
  }

  console.log("──────────────────────────────────────────────────────────");
}

// ─────────────────────────────────────────────
//  Run
// ─────────────────────────────────────────────
runAccuracyCheck();