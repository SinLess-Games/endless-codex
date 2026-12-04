import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { cleanProfilePicturePng } from "@/worker/lib/profile-picture-png";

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
