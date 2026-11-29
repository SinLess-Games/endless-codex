/* global __ENV */
import http from "k6/http";
import { check, sleep } from "k6";

/**
 * Read-only local API baseline. Never target a deployed environment.
 * Run: k6 run tests/performance/api-baseline.js
 */
const target = (__ENV.BASE_URL || "http://127.0.0.1:5173").replace(/\/$/, "");
// k6 does not provide the browser URL global. Accept only a literal
// loopback origin and a valid optional port, never paths or credentials.
const match = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::([0-9]{1,5}))?$/.exec(target);
if (!match || (match[1] && (Number(match[1]) < 1 || Number(match[1]) > 65535))) {
  throw new Error("Load tests are restricted to local loopback targets");
}

export const options = {
  scenarios: {
    local_smoke: {
      executor: "constant-vus",
      vus: 2,
      duration: "20s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500"],
    checks: ["rate>0.99"],
  },
  tags: { suite: "api-baseline", environment: "local" },
};

export default function () {
  const response = http.get(`${target}/api/v1/health`, {
    tags: { endpoint: "health" },
    headers: { Accept: "application/json" },
    timeout: "5s",
    redirects: 0,
  });
  check(response, {
    "health returns 200": (r) => r.status === 200,
    "health reports ok": (r) => {
      try {
        const body = r.json();
        return body.status === "ok" && body.service === "endless-codex";
      } catch {
        return false;
      }
    },
  });
  sleep(0.5);
}
