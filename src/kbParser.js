import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// Fix __dirname in ESM
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─────────────────────────────────────────────
// Config
// ─────────────────────────────────────────────
const DATABASE_DIR   = path.resolve(__dirname, "./Database");
const PARSED_OUT_DIR = path.resolve(__dirname, "./finalKBParse");

// ─────────────────────────────────────────────
// Normalize heading
// ─────────────────────────────────────────────
export function normalizeHeading(raw) {
  return raw
    .replace(/^#+\s*/, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

// ─────────────────────────────────────────────
// Parse one file
// ─────────────────────────────────────────────
export function parseKBFile(filePath) {
  const raw   = fs.readFileSync(filePath, "utf-8");
  const lines = raw.split("\n");

  let title = "";
  let normalizedTitle = "";
  const sections = [];

  let currentSection = null;
  let currentSubsection = null;
  const bodyBuffer = [];

  const flushBuffer = () => {
    const text = bodyBuffer.join("\n").trim();
    bodyBuffer.length = 0;
    return text;
  };

  for (const line of lines) {

    if (/^#\s/.test(line)) {
      title = line.replace(/^#\s*/, "").trim();
      normalizedTitle = normalizeHeading(line);
      continue;
    }

    if (/^##\s/.test(line) && !/^###/.test(line)) {

      if (currentSubsection) {
        currentSubsection.content = flushBuffer();
        currentSubsection = null;
      } else if (currentSection) {
        currentSection.content = flushBuffer();
      } else {
        flushBuffer();
      }

      currentSection = {
        heading: line.replace(/^##\s*/, "").trim(),
        normalizedHeading: normalizeHeading(line),
        content: "",
        children: [],
      };

      sections.push(currentSection);
      continue;
    }

    if (/^###\s/.test(line)) {

      if (currentSubsection) {
        currentSubsection.content = flushBuffer();
      } else if (currentSection) {
        currentSection.content = flushBuffer();
      }

      currentSubsection = {
        heading: line.replace(/^###\s*/, "").trim(),
        normalizedHeading: normalizeHeading(line),
        content: "",
        children: [],
      };

      if (currentSection) {
        currentSection.children.push(currentSubsection);
      }

      continue;
    }

    bodyBuffer.push(line);
  }

  const remaining = flushBuffer();

  if (currentSubsection) {
    currentSubsection.content = remaining;
  } else if (currentSection) {
    currentSection.content = remaining;
  }

  if (!title) {
    console.warn(`[Parser] ⚠ No # title found in: ${filePath}`);
    return null;
  }

  return { filePath, title, normalizedTitle, sections };
}

// ─────────────────────────────────────────────
// Save JSON
// ─────────────────────────────────────────────
function saveArticleTree(article, outputDir) {

  const safeFileName = article.title
    .replace(/[^a-zA-Z0-9 ]/g, "")
    .trim()
    .replace(/\s+/g, "_");

  const outputPath = path.join(outputDir, `${safeFileName}.json`);

  fs.writeFileSync(outputPath, JSON.stringify(article, null, 2), "utf-8");

  console.log(`[Parser] ✅ Saved tree → ${outputPath}`);
}

// ─────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────
export function parseAllAndSave(
  databaseDir = DATABASE_DIR,
  outputDir = PARSED_OUT_DIR
) {

  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
    console.log(`[Parser] Created output folder: ${outputDir}\n`);
  }

  const txtFiles = fs
    .readdirSync(databaseDir)
    .filter((f) => f.endsWith(".txt"));

  if (txtFiles.length === 0) {
    console.warn(`[Parser] ⚠ No .txt files found in: ${databaseDir}`);
    return [];
  }

  console.log(`[Parser] Found ${txtFiles.length} KB file(s)\n`);

  const articles = [];

  for (const file of txtFiles) {
    const fullPath = path.join(databaseDir, file);

    console.log(`[Parser] Reading: ${file}`);

    const article = parseKBFile(fullPath);

    if (!article) {
      console.warn(`[Parser] ⚠ Skipped: ${file}\n`);
      continue;
    }

    saveArticleTree(article, outputDir);

    articles.push(article);

    console.log(`[Parser] Title: ${article.title}`);
    console.log(`[Parser] Sections: ${article.sections.length}`);
    console.log(
      `[Parser] Subsections: ${
        article.sections.reduce((n, s) => n + s.children.length, 0)
      }\n`
    );
  }

  console.log("─".repeat(60));
  console.log(`[Parser] Done. ${articles.length} article(s) parsed.`);
  console.log("─".repeat(60) + "\n");

  return articles;
}

// ─────────────────────────────────────────────
// Run directly in ESM
// ─────────────────────────────────────────────
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  parseAllAndSave();
}