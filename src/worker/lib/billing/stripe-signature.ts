/** Verify Stripe's raw-body HMAC before parsing any webhook event.
 * This primitive does not authorize fulfillment or expose a public endpoint.
 */
export async function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  nowMs: number = Date.now(),
): Promise<boolean> {
  if (!header || !secret || !Number.isFinite(nowMs)) return false;
  const entries = header.split(",").map((entry) => entry.trim().split("="));
  const timestampText = entries.find(([key]) => key === "t")?.[1];
  if (!timestampText || !/^\d+$/.test(timestampText)) return false;
  const timestamp = Number(timestampText);
  if (!Number.isSafeInteger(timestamp) || Math.abs(nowMs / 1000 - timestamp) > 300) return false;
  const signatures = entries.flatMap(([key, value]) =>
    key === "v1" && typeof value === "string" && /^[a-f0-9]{64}$/i.test(value)
      ? [value.toLowerCase()]
      : [],
  );
  if (!signatures.length) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${rawBody}`)),
  );
  const expected = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  // Compare full-length digests without early exit.
  return signatures.some((signature) => {
    let difference = 0;
    for (let i = 0; i < expected.length; i++)
      difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
    return difference === 0;
  });
}
