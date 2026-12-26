export function readLoopbackAuthOrigin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    const hosts = ["localhost", "127.0.0.1", "[::1]"];
    return ["http:", "https:"].includes(url.protocol) &&
      hosts.includes(url.hostname) &&
      url.origin === value
      ? value
      : null;
  } catch {
    return null;
  }
}
