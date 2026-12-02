#!/usr/bin/env node
/**
 * Shared store-catalog paths and CLI option parsing.
 *
 * The catalog lives outside this repo. STORE_CATALOG or `--catalog` selects
 * its deliverables directory; default points at the existing catalog.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";

export const DEFAULT_STORE_CATALOG =
  "/mnt/data/Liberary/store/shipschematic-api/catalog/deliverables";

export function parseArgs(argv, valueOptions = []) {
  const values = {};
  const rest = [];

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const matched = valueOptions.find(
      (option) => arg === `--${option}` || arg.startsWith(`--${option}=`),
    );
    if (!matched) {
      rest.push(arg);
      continue;
    }
    if (arg.includes("=")) {
      values[matched] = arg.slice(arg.indexOf("=") + 1);
    } else {
      values[matched] = argv[index + 1];
      index += 1;
    }
    if (!values[matched]) throw new Error(`--${matched} needs a value.`);
  }

  return { values, rest };
}

export function catalogDir(options = {}, env = process.env) {
  const path = resolve(
    options.catalog ?? env.STORE_CATALOG ?? DEFAULT_STORE_CATALOG,
  );
  return basename(path) === "deliverables" ? path : join(path, "deliverables");
}

export function catalogRoot(deliverablesDir) {
  return dirname(deliverablesDir);
}

export function relPath(from, to) {
  return relative(from, to).split("\\").join("/");
}

const SKIP_NAMES = new Set([
  ".git",
  ".github",
  ".codegraph",
  "node_modules",
  "dist",
  "out",
  ".next",
  ".firebase",
  ".scratch",
  "__pycache__",
  ".pytest_cache",
  ".cache",
  "exports",
  ".DS_Store",
  "AGENTS.md",
  "opencode",
]);

export function isSkippedSourcePath(rel) {
  if (rel === "docs/agents" || rel.startsWith("docs/agents/")) return true;
  return rel.split("/").some(
    (part) =>
      SKIP_NAMES.has(part) ||
      part.endsWith(".log") ||
      (part.startsWith(".env") && part !== ".env.example"),
  );
}

export function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

export function walkFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(path) : [path];
  });
}

export function findProductFile(root, offerId) {
  for (const file of walkFiles(join(root, "products")).sort()) {
    if (!file.endsWith(".json")) continue;
    const product = JSON.parse(readFileSync(file, "utf8"));
    if (product.offerId === offerId) return { file, product };
  }
  return null;
}
