#!/usr/bin/env node
/**
 * Validate and package already-built store artifacts for upload.
 *
 * Place built files under artifacts/store/<offerId>/<version>/{free,gated}/,
 * then run:
 *   npm run artifacts
 *
 * This writes CHECKSUMS.txt, SHA256SUMS, and artifact.json. It does not build
 * the native applications.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const config = JSON.parse(readFileSync(join(root, "store.config.json"), "utf8"));
const offerId = config.offerId;
const version = config.version;
const versionDir = resolve(root, "artifacts/store", offerId, version);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function walkFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(path) : [path];
  });
}

function writeTierChecksums(tierDir) {
  const files = walkFiles(tierDir)
    .filter((file) => !/CHECKSUMS\.txt$/i.test(file))
    .sort();
  const lines = files.map((file) => `${sha256(file)}  ${relative(tierDir, file).split("\\").join("/")}`);
  writeFileSync(join(tierDir, "CHECKSUMS.txt"), `${lines.join("\n")}\n`);
}

if (!existsSync(versionDir)) fail(`Missing ${versionDir}. Stage built files there first.`);

for (const filename of config.free?.filenames ?? []) {
  if (!existsSync(join(versionDir, "free", filename))) {
    fail(`Missing free artifact: free/${filename}`);
  }
}
for (const variant of config.gated ?? []) {
  if (!existsSync(join(versionDir, "gated", variant.filename))) {
    fail(`Missing gated artifact: gated/${variant.filename}`);
  }
}

mkdirSync(join(versionDir, "free"), { recursive: true });
mkdirSync(join(versionDir, "gated"), { recursive: true });
writeTierChecksums(join(versionDir, "free"));
writeTierChecksums(join(versionDir, "gated"));

const payloadFiles = walkFiles(versionDir).filter((file) => !["SHA256SUMS", "artifact.json"].includes(relative(versionDir, file).split("\\").join("/"))).sort();
const sums = payloadFiles.map((file) => `${sha256(file)}  ${relative(versionDir, file).split("\\").join("/")}`);
writeFileSync(join(versionDir, "SHA256SUMS"), `${sums.join("\n")}\n`);

const metadata = {
  kind: "store",
  offerId,
  version,
  generatedAt: new Date().toISOString(),
  gated: (config.gated ?? []).map((variant) => ({
    sku: variant.sku,
    filename: variant.filename,
    sha256: sha256(join(versionDir, "gated", variant.filename)),
  })),
  bytes: 0,
  files: 0,
};
const artifactPath = join(versionDir, "artifact.json");
const checksumPath = join(versionDir, "SHA256SUMS");
const publishedFiles = [...walkFiles(versionDir), checksumPath, artifactPath];
metadata.files = publishedFiles.length;
let converged = false;
for (let attempt = 0; attempt < 4; attempt += 1) {
  writeFileSync(artifactPath, `${JSON.stringify(metadata, null, 2)}\n`);
  const total = publishedFiles.reduce((sum, file) => sum + statSync(file).size, 0);
  if (metadata.bytes === total) {
    converged = true;
    break;
  }
  metadata.bytes = total;
}
if (!converged) throw new Error("artifact.json bytes did not converge");

console.log(`validated ${offerId}@${version}`);