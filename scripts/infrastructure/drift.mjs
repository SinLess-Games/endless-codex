import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { readFileSync, statSync } from "node:fs";
import process from "node:process";

const targets = ["dev", "prod"].flatMap((environment) =>
  ["cloudflare", "grafana"].map((provider) => ({ environment, provider })),
);

// Only report target identity and exit status. Terraform output may contain
// sensitive state and must never be sent to Discord or stored as an artifact.
export function checkDrift(run = spawnSync) {
  return targets.map(({ environment, provider }) => {
    const launcher = [
      fileURLToPath(new URL("./terraform.mjs", import.meta.url)),
      environment,
      ...(provider === "grafana" ? ["grafana"] : []),
    ];
    // An empty/missing remote state is not evidence of a clean environment.
    // Capture resource addresses only long enough to verify managed state exists.
    const state = run(process.execPath, [...launcher, "state", "list"], {
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 60_000,
      encoding: "utf8",
    });
    if (state.error || state.signal || state.status !== 0 || !state.stdout?.trim()) {
      return { environment, provider, status: "unverified" };
    }
    const args = [
      ...launcher,
      "plan",
      "-refresh-only",
      "-detailed-exitcode",
      "-input=false",
      "-lock-timeout=30s",
      "-no-color",
    ];
    const result = run(process.execPath, args, {
      stdio: ["ignore", "ignore", "ignore"],
      timeout: 180_000,
    });
    const status =
      result.error || result.signal
        ? "unverified"
        : result.status === 0
          ? "clean"
          : result.status === 2
            ? "drift"
            : "unverified";
    return { environment, provider, status };
  });
}

// Fixed labels and enumerated outcomes only; never export Terraform output.
export function metricPayload(checks, checkedAt) {
  const timeUnixNano = (BigInt(checkedAt.getTime()) * 1000000n).toString();
  return {
    resourceMetrics: [
      {
        scopeMetrics: [
          {
            scope: { name: "endless-codex-drift" },
            metrics: [
              {
                name: "endless_codex_terraform_drift_status",
                description: "0 clean, 1 drift, 2 unverified",
                gauge: {
                  dataPoints: targets.map(({ environment, provider }) => {
                    const matching = checks.filter(
                      (check) => check.environment === environment && check.provider === provider,
                    );
                    const status = matching.length === 1 ? matching[0].status : "unverified";
                    return {
                      attributes: [
                        { key: "environment", value: { stringValue: environment } },
                        { key: "provider", value: { stringValue: provider } },
                      ],
                      timeUnixNano,
                      asInt: status === "clean" ? "0" : status === "drift" ? "1" : "2",
                    };
                  }),
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

export async function publishMetrics(config, checks, checkedAt, send = fetch) {
  let url;
  try {
    url = new URL(config.endpoint);
    if (
      url.protocol !== "https:" ||
      !/^otlp-gateway-[a-z0-9-]+\.grafana\.net$/.test(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash ||
      url.pathname !== "/otlp/v1/metrics" ||
      !/^\d+$/.test(config.instanceId) ||
      !config.token
    ) {
      throw new Error("invalid");
    }
  } catch {
    throw new Error("Invalid Grafana metrics configuration.");
  }
  try {
    const result = await send(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization:
          "Basic " + Buffer.from(config.instanceId + ":" + config.token).toString("base64"),
      },
      body: JSON.stringify(metricPayload(checks, checkedAt)),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!result.ok || result.status !== 200) throw new Error("failed");
    const response = await result.json();
    if (Number(response?.partialSuccess?.rejectedDataPoints ?? 0) !== 0) throw new Error("partial");
  } catch {
    throw new Error("Grafana metric publication could not be verified.");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const publish = process.argv.length === 3 && process.argv[2] === "--metrics";
  if (process.argv.length !== 2 && !publish) {
    console.error("Only --metrics optionally accepted; drift is read-only.");
    process.exitCode = 1;
  } else {
    const checks = checkDrift();
    const checkedAt = new Date();
    console.log(JSON.stringify({ checkedAt: checkedAt.toISOString(), checks }));
    process.exitCode = checks.some(({ status }) => status === "unverified")
      ? 1
      : checks.some(({ status }) => status === "drift")
        ? 2
        : 0;
    if (publish) {
      try {
        const file = fileURLToPath(
          new URL("../../infrastructure/.drift-metrics.json", import.meta.url),
        );
        if ((statSync(file).mode & 0o077) !== 0) throw new Error("unsafe permissions");
        await publishMetrics(JSON.parse(readFileSync(file, "utf8")), checks, checkedAt);
        console.log("Grafana acknowledged the sanitized metric report.");
      } catch {
        console.error("Metric publication unverified; check the owner-only metrics credentials.");
        process.exitCode = 1;
      }
    }
  }
}
