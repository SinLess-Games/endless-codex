/**
 * Remote Write 1.0 transport for already aggregated, ordered Prometheus samples.
 * The producer owns durable series state, label allowlisting and retry ordering.
 * Do not call this from HTTP request middleware or aggregate in Worker globals.
 */
export interface PrometheusSample {
  value: number;
  timestamp: number;
}

export interface PrometheusSeries {
  labels: Readonly<Record<string, string>>;
  samples: readonly PrometheusSample[];
}

export interface PrometheusConfig {
  url: string;
  username: string;
  password: string;
}

export type PrometheusWriteResult =
  { outcome: "sent" | "empty" } | { outcome: "retryable" | "rejected"; status?: number };

const MAX_SERIES = 100;
const MAX_SAMPLES = 1000;
const MAX_BYTES = 256 * 1024;
const encoder = new TextEncoder();

function varint(value: number): number[] {
  const bytes: number[] = [];
  do {
    const low = value % 128;
    value = Math.floor(value / 128);
    bytes.push(low + (value ? 128 : 0));
  } while (value);
  return bytes;
}

function field(tag: number, data: Uint8Array | number[]): number[] {
  return [tag, ...varint(data.length), ...data];
}

function invalid(): never {
  throw new Error("Invalid Prometheus Remote Write batch or configuration");
}

/** Encode the stable WriteRequest subset (labels and ordinary float samples). */
export function encodePrometheusBatch(series: readonly PrometheusSeries[]): Uint8Array {
  if (series.length > MAX_SERIES) invalid();
  const output: number[] = [];
  const seen = new Set<string>();
  let sampleCount = 0;
  for (const item of series) {
    const labels = Object.entries(item.labels).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (
      labels.length > 12 ||
      !/^endless_codex[a-zA-Z0-9_:]*$/.test(item.labels.__name__ ?? "") ||
      !item.samples.length
    )
      invalid();
    const key = JSON.stringify(labels);
    if (seen.has(key)) invalid();
    seen.add(key);
    const message: number[] = [];
    for (const [name, value] of labels) {
      if (
        !/^(?:__name__|service|environment|ec_env|route|method|status|outcome|le)$/.test(name) ||
        typeof value !== "string" ||
        !/^[a-zA-Z0-9_:/+.=-]{1,100}$/.test(value)
      )
        invalid();
      const label = [...field(10, encoder.encode(name)), ...field(18, encoder.encode(value))];
      message.push(...field(10, label));
    }
    let previous = -1;
    for (const sample of item.samples) {
      if (
        !Number.isFinite(sample.value) ||
        !Number.isSafeInteger(sample.timestamp) ||
        sample.timestamp <= previous ||
        ++sampleCount > MAX_SAMPLES
      )
        invalid();
      previous = sample.timestamp;
      const value = new Uint8Array(8);
      new DataView(value.buffer).setFloat64(0, sample.value, true);
      const encoded = [9, ...value, 16, ...varint(sample.timestamp)];
      message.push(...field(18, encoded));
    }
    // Avoid spreading the entire request as function arguments.
    const wrapped = field(10, message);
    if (output.length + wrapped.length > MAX_BYTES) invalid();
    for (const byte of wrapped) output.push(byte);
  }
  return Uint8Array.from(output);
}

/**
 * Valid raw Snappy block using literal chunks (no match compression).
 * Not framed Snappy. Bounded batches avoid large allocations; compression
 * efficiency can be improved with a reviewed codec and lockfile later.
 */
export function encodeSnappyBlock(input: Uint8Array): Uint8Array {
  if (input.length > MAX_BYTES) invalid();
  const result = varint(input.length);
  for (let offset = 0; offset < input.length; offset += 65536) {
    const size = Math.min(65536, input.length - offset);
    const n = size - 1;
    if (size <= 60) result.push(n << 2);
    else if (n <= 255) result.push(60 << 2, n);
    else result.push(61 << 2, n & 255, n >>> 8);
    for (let i = 0; i < size; i++) result.push(input[offset + i]);
  }
  return Uint8Array.from(result);
}

/** One bounded send attempt; the durable producer must schedule any retry. */
export async function writePrometheusBatch(
  config: PrometheusConfig,
  series: readonly PrometheusSeries[],
  send: typeof fetch = fetch,
): Promise<PrometheusWriteResult> {
  let url: URL;
  try {
    url = new URL(config.url);
  } catch {
    return invalid();
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/\/(?:api\/prom\/push|api\/v1\/write)$/.test(url.pathname) ||
    !/^[\x21-\x39\x3b-\x7e]{1,256}$/.test(config.username) ||
    !/^[\x21-\x7e]{1,4096}$/.test(config.password)
  )
    invalid();
  const protobuf = encodePrometheusBatch(series);
  if (!protobuf.length) return { outcome: "empty" };
  const bytes = encodeSnappyBlock(protobuf);
  // Copy into an ArrayBuffer-backed body compatible with Worker and DOM types.
  const body = new ArrayBuffer(bytes.length);
  new Uint8Array(body).set(bytes);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await send(url.toString(), {
      method: "POST",
      redirect: "error",
      signal: controller.signal,
      headers: {
        Authorization: "Basic " + btoa(config.username + ":" + config.password),
        "Content-Type": "application/x-protobuf",
        "Content-Encoding": "snappy",
        "X-Prometheus-Remote-Write-Version": "0.1.0",
        "User-Agent": "endless-codex-remote-write/1",
      },
      body,
    });
    const status = response.status;
    if (response.body) void response.body.cancel().catch(() => {});
    if (status >= 200 && status < 300) return { outcome: "sent" };
    return {
      outcome: status === 429 || status >= 500 ? "retryable" : "rejected",
      status,
    };
  } catch {
    // Never surface a URL, credential, upstream body or raw exception.
    return { outcome: "retryable" };
  } finally {
    clearTimeout(timer);
  }
}
