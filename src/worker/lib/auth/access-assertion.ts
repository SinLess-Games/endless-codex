import { z } from "zod";

const headerSchema = z.object({
  alg: z.literal("RS256"),
  kid: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});
const claimsSchema = z.object({
  iss: z.string(),
  aud: z.array(z.string()).max(10),
  sub: z.string().min(1).max(256),
  type: z.literal("app"),
  email: z.email(),
  exp: z.number().int(),
  iat: z.number().int(),
  nbf: z.number().int().optional(),
});
const wellKnown = "https://sinless-industries.cloudflareaccess.com";
const audience = "cec8fa166596dad25bbca90abaf317024ec5eeb29ee90563d7d99e88abf0def4";
const decode = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (s: string): unknown => JSON.parse(new TextDecoder().decode(decode(s)));

export async function verifyDevAccessAssertion(
  jwt: string,
  now: number,
  fetchKeys: typeof fetch = fetch,
) {
  if (jwt.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt))
    return null;
  try {
    const [header, body, signature] = jwt.split(".");
    const parsed = headerSchema.parse(json(header));
    const claims = claimsSchema.parse(json(body));
    if (
      claims.iss !== wellKnown ||
      !claims.aud.includes(audience) ||
      claims.exp <= now ||
      claims.iat > now + 30 ||
      (claims.nbf ?? 0) > now + 30
    )
      return null;
    const response = await fetchKeys(wellKnown + "/cdn-cgi/access/certs", {
      // This pinned Workers compatibility date does not support redirect:error.
      // Manual mode never follows a redirect; the non-2xx check below rejects it.
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return null;
    const jwks = z
      .object({
        keys: z
          .array(
            z.object({
              kid: z.string(),
              kty: z.literal("RSA"),
              alg: z.literal("RS256").optional(),
              use: z.literal("sig").optional(),
              n: z.string().max(2048),
              e: z.string().max(16),
            }),
          )
          .max(20),
      })
      .parse(await response.json());
    const jwk = jwks.keys.find((key) => key.kid === parsed.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return (await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decode(signature),
      new TextEncoder().encode(header + "." + body),
    ))
      ? claims.sub
      : null;
  } catch {
    return null;
  }
}
