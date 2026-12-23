import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { inflateRawSync, gunzipSync } from "node:zlib";

const limit = 24 * 1024 * 1024;
export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// GitHub artifact ZIP: only a conventional, single-disk, non-ZIP64 archive.
// Read central directory sizes (local headers can use data descriptors).
export function extractArtifact(zip) {
  if (!Buffer.isBuffer(zip) || zip.length > limit || zip.length < 22)
    throw new Error("Invalid artifact ZIP size.");
  let eoc = zip.length - 22;
  while (eoc >= Math.max(0, zip.length - 65557) && zip.readUInt32LE(eoc) !== 0x06054b50) eoc--;
  if (
    eoc < 0 ||
    zip.readUInt32LE(eoc) !== 0x06054b50 ||
    zip.readUInt16LE(eoc + 4) ||
    zip.readUInt16LE(eoc + 6)
  )
    throw new Error("Invalid artifact ZIP directory.");
  const count = zip.readUInt16LE(eoc + 10);
  let cursor = zip.readUInt32LE(eoc + 16);
  if (count > 8) throw new Error("Unexpected artifact file count.");
  const entries = new Map();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > eoc || zip.readUInt32LE(cursor) !== 0x02014b50)
      throw new Error("Invalid artifact ZIP entry.");
    const method = zip.readUInt16LE(cursor + 10);
    const compressed = zip.readUInt32LE(cursor + 20);
    const size = zip.readUInt32LE(cursor + 24);
    const nameLen = zip.readUInt16LE(cursor + 28);
    const extraLen = zip.readUInt16LE(cursor + 30);
    const commentLen = zip.readUInt16LE(cursor + 32);
    const local = zip.readUInt32LE(cursor + 42);
    const name = zip.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    cursor += 46 + nameLen + extraLen + commentLen;
    if (
      cursor > eoc ||
      !["production.tar.gz", "development.tar.gz", "SHA256SUMS", "SOURCE_COMMIT"].includes(name) ||
      entries.has(name) ||
      (method !== 0 && method !== 8) ||
      local + 30 > zip.length ||
      zip.readUInt32LE(local) !== 0x04034b50 ||
      (total += size) > limit
    )
      throw new Error("Unexpected artifact entry.");
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (start + compressed > eoc) throw new Error("Truncated artifact entry.");
    const raw = zip.subarray(start, start + compressed);
    const data = method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: limit });
    if (data.length !== size) throw new Error("Artifact entry size mismatch.");
    entries.set(name, data);
  }
  if (entries.size !== 4) throw new Error("Incomplete artifact.");
  return entries;
}

export function extractProduction(zip, expected) {
  if (sha256(zip) !== expected.digest.replace(/^sha256:/, ""))
    throw new Error("Artifact digest mismatch.");
  const entries = extractArtifact(zip);
  if (entries.get("SOURCE_COMMIT").toString("utf8").trim() !== expected.commit)
    throw new Error("Artifact source mismatch.");
  const tar = entries.get("production.tar.gz");
  const checksums = entries.get("SHA256SUMS").toString("utf8").split(/\r?\n/);
  if (!checksums.includes(sha256(tar) + "  production.tar.gz"))
    throw new Error("Production archive checksum mismatch.");
  const data = gunzipSync(tar, { maxOutputLength: limit });
  const files = new Map();
  let cursor = 0;
  while (cursor + 512 <= data.length) {
    const header = data.subarray(cursor, cursor + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (a, b) => header.subarray(a, b).toString("utf8").split("\0")[0];
    const prefix = field(345, 500);
    const name = (prefix ? prefix + "/" : "") + field(0, 100);
    const rawSize = field(124, 136).trim();
    if (!/^[0-7]+$/.test(rawSize)) throw new Error("Invalid tar size.");
    const size = parseInt(rawSize, 8);
    const type = field(156, 157);
    cursor += 512;
    if (
      cursor + size > data.length ||
      !/^(client|endless_codex)(?:\/[A-Za-z0-9._@+ -]+)*\/?$/.test(name) ||
      name.split("/").some((p) => p === ".." || p === ".") ||
      files.has(name)
    )
      throw new Error("Unsafe archive member.");
    if (type === "0" || type === "") files.set(name, data.subarray(cursor, cursor + size));
    else if (type !== "5") throw new Error("Unsupported tar member.");
    cursor += Math.ceil(size / 512) * 512;
  }
  if (
    !files.has("endless_codex/index.js") ||
    !files.has("endless_codex/wrangler.json") ||
    !files.has("client/index.html")
  )
    throw new Error("Incomplete production build.");
  return files;
}
