import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  cleanProfilePicturePng,
  readBoundedProfilePicture,
  maxProfilePictureBytes,
} from "@/worker/lib/profile-picture-png";

function chunk(type: string, body: Buffer) {
  const bytes = Buffer.concat([Buffer.from(type), body]);
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const start = Buffer.alloc(4),
    end = Buffer.alloc(4);
  start.writeUInt32BE(body.length);
  end.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([start, bytes, end]);
}
function png({ side = 1, animated = false, overflow = false } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(side);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("tEXt", Buffer.from("comment\0private metadata")),
    ...(animated ? [chunk("acTL", Buffer.alloc(8))] : []),
    chunk("IDAT", deflateSync(Buffer.alloc(overflow ? 200_000 : 5))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
describe("private profile picture uploads", () => {
  it("removes metadata and returns a valid single raster", async () => {
    const cleaned = await cleanProfilePicturePng(png());
    expect(cleaned).not.toBeNull();
    expect(Buffer.from(cleaned ?? []).includes("private metadata")).toBe(false);
    expect(await cleanProfilePicturePng(cleaned ?? new Uint8Array())).toEqual(cleaned);
  });
  it("rejects animation, invalid CRC, dimensions, and excessive decompression", async () => {
    const altered = png();
    altered[30] ^= 1;
    for (const bad of [
      altered,
      png({ side: 1024 }),
      png({ animated: true }),
      png({ overflow: true }),
    ])
      expect(await cleanProfilePicturePng(bad)).toBeNull();
  });
});

describe("PNG upload boundary cases", () => {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const header = (patch: Record<number, number> = {}) => {
    const h = Buffer.alloc(13);
    h.writeUInt32BE(1);
    h.writeUInt32BE(1, 4);
    h[8] = 8;
    h[9] = 6;
    for (const [i, v] of Object.entries(patch)) h[Number(i)] = v;
    return chunk("IHDR", h);
  };
  const raster = chunk("IDAT", deflateSync(Buffer.alloc(5)));
  const end = chunk("IEND", Buffer.alloc(0));
  const join = (...parts: Buffer[]) => Buffer.concat([signature, ...parts]);
  it("rejects unsupported encodings, malformed chunk order and corrupt compressed data", async () => {
    for (const bad of [
      new Uint8Array(),
      new Uint8Array(maxProfilePictureBytes + 1),
      join(chunk("tEXt", Buffer.alloc(13)), header(), raster, end),
      join(header(), header(), raster, end),
      join(header({ 3: 0 }), raster, end),
      join(header({ 7: 0 }), raster, end),
      join(header({ 8: 16 }), raster, end),
      join(header({ 9: 3 }), raster, end),
      join(header({ 10: 1 }), raster, end),
      join(header({ 11: 1 }), raster, end),
      join(header({ 12: 1 }), raster, end),
      join(header(), raster, chunk("tEXt", Buffer.from("metadata")), raster, end),
      join(header(), raster, chunk("IEND", Buffer.from([1]))),
      join(header(), end),
      join(header(), raster),
      join(header(), chunk("ABCD", Buffer.alloc(4)), raster, end),
      join(header(), chunk("tRNS", Buffer.alloc(4)), raster, end),
      join(header(), chunk("IDAT", Buffer.from([1, 2, 3, 4, 5])), end),
      join(header(), chunk("IDAT", deflateSync(Buffer.from([5, 0, 0, 0, 0]))), end),
      join(header(), chunk("IDAT", deflateSync(Buffer.alloc(4))), end),
      join(header(), raster, end, Buffer.from([1])),
      png().subarray(0, -3),
    ])
      expect(await cleanProfilePicturePng(bad)).toBeNull();
    expect(
      await cleanProfilePicturePng(
        join(header({ 9: 2 }), chunk("IDAT", deflateSync(Buffer.alloc(4))), end),
      ),
    ).not.toBeNull();
  });
  it("bounds streamed request bodies and cancels excess input", async () => {
    expect(await readBoundedProfilePicture(null)).toBeNull();
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array([1, 2]));
        c.enqueue(new Uint8Array([3]));
        c.close();
      },
    });
    expect(await readBoundedProfilePicture(stream)).toEqual(new Uint8Array([1, 2, 3]));
    let cancelled = false;
    const large = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new Uint8Array(maxProfilePictureBytes + 1));
      },
      cancel() {
        cancelled = true;
      },
    });
    expect(await readBoundedProfilePicture(large)).toBeNull();
    expect(cancelled).toBe(true);
  });
});
