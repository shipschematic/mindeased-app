import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { relPath, sha256, walkFiles } from "./store-config.mjs";

export function verifyChecksums(versionDir) {
  const errors = [];
  const sumsPath = join(versionDir, "SHA256SUMS");
  const expected = new Map();

  if (!existsSync(sumsPath)) {
    return {
      expected,
      errors: ["missing SHA256SUMS; rebuild the artifact set"],
    };
  }

  for (const line of readFileSync(sumsPath, "utf8").trim().split(/\r?\n/)) {
    const match = line.match(/^([a-f0-9]{64}) {2}(.+)$/);
    if (!match) {
      errors.push(`malformed SHA256SUMS line: ${line}`);
      continue;
    }
    expected.set(match[2], match[1]);
  }

  const payload = walkFiles(versionDir)
    .filter(
      (file) =>
        !["SHA256SUMS", "artifact.json"].includes(relPath(versionDir, file))
    )
    .map((file) => relPath(versionDir, file));

  for (const path of payload) {
    if (!expected.has(path)) errors.push(`SHA256SUMS does not list ${path}`);
  }
  for (const [path, hash] of expected) {
    const file = join(versionDir, path);
    if (!existsSync(file)) errors.push(`SHA256SUMS lists missing ${path}`);
    else if (sha256(file) !== hash)
      errors.push(`checksum mismatch for ${path}`);
  }

  return { expected, errors };
}
