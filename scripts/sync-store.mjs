#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import {
  catalogDir,
  catalogRoot,
  findProductFile,
  parseArgs,
  relPath,
  sha256,
  walkFiles,
} from "./lib/store-config.mjs";
import { verifyChecksums } from "./lib/checksums.mjs";

const { values, rest } = parseArgs(process.argv.slice(2), ["catalog", "offer"]);
const root = resolve(import.meta.dirname, "..");
const config = JSON.parse(
  readFileSync(join(root, "store.config.json"), "utf8")
);
const deliverablesDir = catalogDir(values);
const catalogRootDir = catalogRoot(deliverablesDir);
const write = rest.includes("--write");
const TIERS = ["free", "gated"];
const versionDir = resolve(
  root,
  "artifacts/store",
  config.offerId,
  config.version
);

function fail(message) {
  throw new Error(message);
}

if (!existsSync(versionDir)) {
  console.error(`Missing ${versionDir}. Run npm run artifacts first.`);
  process.exit(1);
}

function verifiedChecksums() {
  const { expected, errors } = verifyChecksums(versionDir);
  for (const error of errors) fail(`${error}. Rebuild the artifact set.`);
  return expected;
}

function checkedMetadata(checksums) {
  const metadataPath = join(versionDir, "artifact.json");
  if (!existsSync(metadataPath))
    fail(`Missing ${relPath(root, metadataPath)}. Rebuild the artifact set.`);
  const metadata = JSON.parse(readFileSync(metadataPath, "utf8"));
  if (
    metadata.offerId !== config.offerId ||
    metadata.version !== config.version
  ) {
    fail(
      `Stale artifact.json for ${config.offerId}. Rebuild the artifact set.`
    );
  }
  for (const variant of config.gated) {
    if (!variant.sku) fail(`${config.offerId}: gated entry needs a sku.`);
    const recorded = (metadata.gated ?? []).find(
      (item) => item.sku === variant.sku
    );
    if (!recorded || recorded.filename !== variant.filename) {
      fail(
        `Stale gated metadata for ${variant.sku}. Rebuild the artifact set.`
      );
    }
    const hash = checksums.get(`gated/${variant.filename}`);
    if (recorded.sha256 !== hash)
      fail(`Stale checksum for ${variant.filename}. Rebuild the artifact set.`);
  }
}

function plannedFiles() {
  const planned = [];
  for (const tier of TIERS) {
    const source = join(versionDir, tier);
    if (!existsSync(source)) continue;
    for (const file of walkFiles(source)) {
      if (/CHECKSUMS\.txt$/i.test(file)) continue;
      planned.push({
        from: file,
        to: join(deliverablesDir, config.offerId, tier, relPath(source, file)),
        tier,
      });
    }
  }
  return planned;
}

function removeStaleFiles(planned) {
  const keep = new Set(planned.map((item) => item.to));
  for (const tier of TIERS) {
    const directory = join(deliverablesDir, config.offerId, tier);
    for (const file of walkFiles(directory)) {
      if (/CHECKSUMS\.txt$/i.test(file) || keep.has(file)) continue;
      rmSync(file);
      console.log(`remove stale ${relPath(root, file)}`);
    }
  }
}

function tierChecksums(directory) {
  const list = walkFiles(directory)
    .filter((file) => !/CHECKSUMS\.txt$/i.test(file))
    .sort();
  const lines = list.map(
    (file) => `${sha256(file)}  ${relPath(directory, file)}`
  );
  return `${lines.join("\n")}\n`;
}

function updateCatalog() {
  const found = findProductFile(catalogRootDir, config.offerId);
  if (!found)
    fail(
      `Missing catalog product for ${config.offerId} under ${join(catalogRootDir, "products")}.`
    );
  const freeSourceFiles = new Set(
    walkFiles(join(versionDir, "free")).map((file) =>
      relPath(join(versionDir, "free"), file)
    )
  );
  for (const file of found.product.free?.files ?? []) {
    if (!freeSourceFiles.has(file.filename)) continue;
    const source = join(versionDir, "free", file.filename);
    file.bytes = statSync(source).size;
    file.sha256 = sha256(source);
    file.status = "packaged";
  }
  for (const variant of config.gated) {
    const sku = (found.product.paid ?? []).find(
      (item) => item.sku === variant.sku
    );
    if (!sku)
      fail(`Catalog product ${config.offerId} has no sku ${variant.sku}.`);
    const file = join(versionDir, "gated", variant.filename);
    sku.deliverable = {
      ...sku.deliverable,
      fileKey: sku.deliverable?.fileKey ?? `products/${variant.filename}`,
      tier: "gated",
      filename: variant.filename,
      status: "packaged",
      uploaded: false,
      bytes: statSync(file).size,
      sha256: sha256(file),
    };
  }
  found.product.blockers = (found.product.blockers ?? []).filter(
    (item) => !/not packaged or uploaded/i.test(item)
  );
  found.product.next = (found.product.next ?? []).filter(
    (item) => !/^package\b/i.test(item)
  );
  writeFileSync(found.file, `${JSON.stringify(found.product, null, 2)}\n`);
}

function regenerateIndex() {
  const tool = join(catalogRootDir, "tools", "deliverables.mjs");
  if (!existsSync(tool)) fail(`Missing catalog index tool: ${tool}`);
  const result = spawnSync(process.execPath, [tool], {
    cwd: catalogRootDir,
    stdio: "inherit",
  });
  if (result.error)
    fail(`Could not start catalog index tool: ${result.error.message}`);
  if (result.status !== 0)
    fail(`Catalog index tool failed for ${config.offerId}.`);
  const indexPath = join(deliverablesDir, "INDEX.md");
  if (!existsSync(indexPath))
    fail(`Catalog index was not generated: ${indexPath}`);
  const index = readFileSync(indexPath, "utf8");
  if (!index.includes(config.offerId))
    fail(`Catalog index does not list ${config.offerId}.`);
  for (const variant of config.gated) {
    for (const token of [variant.sku, variant.filename]) {
      if (!index.includes(token))
        fail(`Catalog index does not list ${token} for ${config.offerId}.`);
    }
  }
  console.log(`updated ${relPath(root, indexPath)}`);
}

try {
  const checksums = verifiedChecksums();
  checkedMetadata(checksums);
  const planned = plannedFiles();
  if (planned.length === 0) fail(`No packages found in ${versionDir}.`);

  for (const item of planned) {
    console.log(
      `${write ? "copy" : "would copy"} ${relPath(root, item.from)} -> ${relPath(root, item.to)}`
    );
  }

  if (!write) {
    console.log(
      "\nDry run. Re-run with --write to update the store catalogue."
    );
  } else {
    removeStaleFiles(planned);
    for (const item of planned) {
      mkdirSync(dirname(item.to), { recursive: true });
      copyFileSync(item.from, item.to);
    }
    for (const tier of TIERS) {
      const directory = join(deliverablesDir, config.offerId, tier);
      if (!existsSync(directory)) continue;
      writeFileSync(join(directory, "CHECKSUMS.txt"), tierChecksums(directory));
      console.log(`updated ${relPath(root, join(directory, "CHECKSUMS.txt"))}`);
    }
    updateCatalog();
    regenerateIndex();
    console.log(`\nSynced ${config.offerId}@${config.version}.`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
