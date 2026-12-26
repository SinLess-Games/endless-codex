import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { gzipSync } from "node:zlib";
import { extractProduction, sha256 } from "./artifact.mjs";

function tar(files) {
  const parts = [];
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const header = Buffer.alloc(512);
    header.write(name);
    header.write(data.length.toString(8).padStart(11, "0"), 124);
    header.write("0", 156);
    parts.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));
}
function zip(files) {
  const locals = [],
    central = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    locals.push(local, n, data);
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50);
    h.writeUInt32LE(data.length, 20);
    h.writeUInt32LE(data.length, 24);
    h.writeUInt16LE(n.length, 28);
    h.writeUInt32LE(offset, 42);
    central.push(h, n);
    offset += local.length + n.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const commit = "a".repeat(40);
const files = {
  "client/index.html": "hello",
  "endless_codex/index.js": "export default {}",
  "endless_codex/wrangler.json": "{}",
};
function fixture(source = commit, members = files) {
  const t = tar(members);
  return zip({
    "production.tar.gz": t,
    "development.tar.gz": t,
    SHA256SUMS: Buffer.from(sha256(t) + "  production.tar.gz\n"),
    SOURCE_COMMIT: Buffer.from(source),
  });
}
test("extracts only a verified complete production artifact", () => {
  const bytes = fixture();
  const result = extractProduction(bytes, { commit, digest: sha256(bytes) });
  assert.equal(result.get("client/index.html").toString(), "hello");
  assert.throws(() => extractProduction(bytes, { commit, digest: "b".repeat(64) }), /digest/);
});
test("rejects changed source, unsafe archive paths and incomplete builds", () => {
  for (const bytes of [
    fixture("b".repeat(40)),
    fixture(commit, { ...files, "client/../secret": "x" }),
    fixture(commit, { "client/index.html": "x" }),
  ])
    assert.throws(() => extractProduction(bytes, { commit, digest: sha256(bytes) }));
});
