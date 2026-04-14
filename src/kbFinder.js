import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// ─────────────────────────────────────────────
//  ESM-safe __dirname
// ─────────────────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);

// ─────────────────────────────────────────────
//  Config — folder where kbParser saved the
//  per-article JSON trees
// ─────────────────────────────────────────────
const PARSED_KB_DIR = path.resolve(__dirname, "./finalKBParse");

// ─────────────────────────────────────────────
//  Normalize a heading string for comparison
//  "Change your email address" → "change your email address"
//  "## Email address"          → "email address"
// ─────────────────────────────────────────────
function normalizeHeading(raw) {
  return raw
    .replace(/^#+\s*/, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

// ─────────────────────────────────────────────
//  Check if a subsection value is effectively
//  empty — Pinecone stores "—" when there is no
//  subsection, so treat all of these as null:
//  null | undefined | "" | "—" | "-" | "–" | "n/a" | "none"
// ─────────────────────────────────────────────
function isEmptySubsection(value) {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    trimmed === ""   ||
    trimmed === "—"  ||   // em dash  ← what Pinecone stores
    trimmed === "-"  ||   // hyphen
    trimmed === "–"  ||   // en dash
    trimmed.toLowerCase() === "n/a"  ||
    trimmed.toLowerCase() === "none"
  );
}

// ─────────────────────────────────────────────
//  Load all parsed JSON trees from finalKBParse/
//  Returns: Map<normalizedTitle → KBArticle>
//  Built once on first call, cached after that
// ─────────────────────────────────────────────
let _articleCache = null;

function loadArticleCache() {
  if (_articleCache) return _articleCache;

  _articleCache = new Map();

  const jsonFiles = fs
    .readdirSync(PARSED_KB_DIR)
    .filter((f) => f.endsWith(".json"));

  if (jsonFiles.length === 0) {
    // console.warn(`[KBFinder] ⚠ No JSON files found in: ${PARSED_KB_DIR}`);
    // console.warn(`[KBFinder]   Run kbParser first to generate trees.`);
    return _articleCache;
  }

  for (const file of jsonFiles) {
    const fullPath = path.join(PARSED_KB_DIR, file);
    try {
      const raw     = fs.readFileSync(fullPath, "utf-8");
      const article = JSON.parse(raw);
      _articleCache.set(article.normalizedTitle, article);
    } catch (err) {
      // console.warn(`[KBFinder] ⚠ Failed to load ${file}: ${err.message}`);
    }
  }

  // console.log(`[KBFinder] Loaded ${_articleCache.size} KB article tree(s) from finalKBParse/\n`);
  return _articleCache;
}

// ─────────────────────────────────────────────
//  Step 1: Find the article by title
// ─────────────────────────────────────────────
function findArticleByTitle(title) {
  const cache      = loadArticleCache();
  const normalized = normalizeHeading(title);

  if (cache.has(normalized)) {
    return cache.get(normalized);
  }

  for (const [key, article] of cache.entries()) {
    if (key.includes(normalized) || normalized.includes(key)) {
      // console.log(`[KBFinder] Partial title match: "${title}" → "${article.title}"`);
      return article;
    }
  }

  return null;
}

// ─────────────────────────────────────────────
//  Step 2: Find the ## section inside article
// ─────────────────────────────────────────────
function findSection(article, sectionName) {
  const normalized = normalizeHeading(sectionName);

  const exact = article.sections.find(
    (s) => s.normalizedHeading === normalized
  );
  if (exact) return exact;

  const partial = article.sections.find(
    (s) =>
      s.normalizedHeading.includes(normalized) ||
      normalized.includes(s.normalizedHeading)
  );

  return partial ?? null;
}

// ─────────────────────────────────────────────
//  Step 3: Find the ### subsection inside section
// ─────────────────────────────────────────────
function findSubsection(section, subsectionName) {
  const normalized = normalizeHeading(subsectionName);

  const exact = section.children.find(
    (c) => c.normalizedHeading === normalized
  );
  if (exact) return exact;

  const partial = section.children.find(
    (c) =>
      c.normalizedHeading.includes(normalized) ||
      normalized.includes(c.normalizedHeading)
  );

  return partial ?? null;
}

// ─────────────────────────────────────────────
//  Build full readable text from ## section
//  including all ### children
// ─────────────────────────────────────────────
function buildSectionText(section) {
  const parts = [];

  parts.push(`## ${section.heading}`);
  if (section.content.trim()) {
    parts.push(section.content.trim());
  }

  for (const child of section.children) {
    parts.push(`### ${child.heading}`);
    if (child.content.trim()) {
      parts.push(child.content.trim());
    }
  }

  return parts.join("\n\n");
}

// ─────────────────────────────────────────────
//  Build text from ### subsection only
// ─────────────────────────────────────────────
function buildSubsectionText(subsection) {
  return `### ${subsection.heading}\n\n${subsection.content.trim()}`;
}

// ─────────────────────────────────────────────
//  MAIN EXPORT
// ─────────────────────────────────────────────
export function runKBFinder(bestMatch) {
  const { title, section, subsection } = bestMatch.kb;

  // Treat "—", "-", "", null as no subsection
  // Pinecone stores "—" when no subsection exists in the KB metadata
  const hasSubsection = !isEmptySubsection(subsection);

  // console.log(
  //   `[KBFinder] Looking up → Title: "${title}" | Section: "${section}"` +
  //   (hasSubsection ? ` | Subsection: "${subsection}"` : ` | Subsection: none`)
  // );

  
  // ── Step 1: Find article ──────────────────────
  const article = findArticleByTitle(title);

  if (!article) {
    // console.warn(`[KBFinder] ✗ No KB file found for title: "${title}"`);
    return {
      found         : false,
      missingLevel  : "file",
      article       : null,
      sectionNode   : null,
      subsectionNode: null,
      extractedText : null,
    };
  }

  // console.log(`[KBFinder] ✓ Article found: "${article.title}" (${article.sections.length} sections)`);

  // ── Step 2: Find section ──────────────────────
  const sectionNode = findSection(article, section);

  if (!sectionNode) {
    // console.warn(`[KBFinder] ✗ Section not found: "${section}" in article "${article.title}"`);
    return {
      found         : false,
      missingLevel  : "section",
      article,
      sectionNode   : null,
      subsectionNode: null,
      extractedText : null,
    };
  }

  // console.log(`[KBFinder] ✓ Section found: "${sectionNode.heading}" (${sectionNode.children.length} subsections)`);

  // ── Step 3: Find subsection (only if a real one exists) ──────────
  if (hasSubsection) {
    const subsectionNode = findSubsection(sectionNode, subsection);

    if (!subsectionNode) {
      // console.warn(`[KBFinder] ✗ Subsection not found: "${subsection}" in section "${sectionNode.heading}"`);
      return {
        found         : false,
        missingLevel  : "subsection",
        article,
        sectionNode,
        subsectionNode: null,
        extractedText : null,
      };
    }

    // console.log(`[KBFinder] ✓ Subsection found: "${subsectionNode.heading}"`);

    return {
      found         : true,
      missingLevel  : null,
      article,
      sectionNode,
      subsectionNode,
      extractedText : buildSubsectionText(subsectionNode),
    };
  }

  // No real subsection — return full section text including all children
  // console.log(`[KBFinder] ✓ No subsection — extracting full section text`);

  return {
    found         : true,
    missingLevel  : null,
    article,
    sectionNode,
    subsectionNode: null,
    extractedText : buildSectionText(sectionNode),
  };
}