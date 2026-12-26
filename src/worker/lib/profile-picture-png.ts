const signature = [137, 80, 78, 71, 13, 10, 26, 10];
export const maxProfilePictureBytes = 350_000;
const maxSide = 384;

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatenate(parts: Uint8Array<ArrayBufferLike>[]) {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

export async function readBoundedProfilePicture(body: ReadableStream<Uint8Array> | null) {
  if (!body) return null;
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxProfilePictureBytes) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return concatenate(parts);
}

/** Accept only bounded, static RGB/RGBA PNGs, removing all ancillary chunks. */
export async function cleanProfilePicturePng(image: Uint8Array) {
  if (
    image.length < 45 ||
    image.length > maxProfilePictureBytes ||
    !signature.every((byte, index) => image[index] === byte)
  )
    return null;
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  const kept = [image.subarray(0, 8)];
  const data: Uint8Array[] = [];
  let width = 0,
    height = 0,
    channels = 0,
    ended = false,
    between = false;
  for (let offset = 8; offset + 12 <= image.length;) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > image.length) return null;
    const type = String.fromCharCode(...image.subarray(offset + 4, offset + 8));
    if (
      !/^[A-Za-z]{4}$/.test(type) ||
      crc32(image.subarray(offset + 4, end - 4)) !== view.getUint32(end - 4)
    )
      return null;
    if (offset === 8 && type !== "IHDR") return null;
    if (type === "IHDR") {
      if (offset !== 8 || length !== 13) return null;
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      channels = image[offset + 17] === 6 ? 4 : image[offset + 17] === 2 ? 3 : 0;
      if (
        !width ||
        !height ||
        width > maxSide ||
        height > maxSide ||
        !channels ||
        image[offset + 16] !== 8 ||
        image[offset + 18] !== 0 ||
        image[offset + 19] !== 0 ||
        image[offset + 20] !== 0
      )
        return null;
      kept.push(image.subarray(offset, end));
    } else if (type === "IDAT") {
      if (between || data.length > 128) return null;
      data.push(image.subarray(offset + 8, end - 4));
      kept.push(image.subarray(offset, end));
    } else if (type === "IEND") {
      if (length !== 0 || end !== image.length || !data.length) return null;
      kept.push(image.subarray(offset, end));
      ended = true;
    } else {
      if (type[0] === type[0].toUpperCase() || ["acTL", "fcTL", "fdAT", "tRNS"].includes(type))
        return null;
      if (data.length) between = true;
    }
    offset = end;
  }
  if (!ended) return null;
  try {
    const row = 1 + width * channels;
    const expected = row * height;
    const input = concatenate(data);
    const reader = new Blob([input])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    let total = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (total + value.byteLength > expected) {
          await reader.cancel();
          return null;
        }
        for (let i = (row - (total % row)) % row; i < value.length; i += row)
          if (value[i] > 4) {
            await reader.cancel();
            return null;
          }
        total += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    return total === expected ? concatenate(kept) : null;
  } catch {
    return null;
  }
}
