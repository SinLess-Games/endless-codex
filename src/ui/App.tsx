import { useState } from "react";
import reactLogo from "./assets/react.svg";
import viteLogo from "/vite.svg";
import cloudflareLogo from "./assets/Cloudflare_Logo.svg";
import honoLogo from "./assets/hono.svg";
import "./App.css";
import { useQuery } from "@tanstack/react-query";
import { trpc } from "@/ui/lib/trpc";
import { Button } from "@/components/ui/button";
import { TelemetryConsent } from "@/ui/TelemetryConsent";

function App() {
  const [count, setCount] = useState(0);
  const ping = useQuery(trpc.system.ping.queryOptions(undefined, { enabled: false, retry: false }));
  const version = useQuery(
    trpc.system.version.queryOptions(undefined, { enabled: false, retry: false }),
  );
  const checking = ping.isFetching || version.isFetching;
  const failed = ping.isError || version.isError;

  return (
    <main className="starter-screen">
      <div>
        <a href="https://vite.dev" target="_blank">
          <img src={viteLogo} className="logo" alt="Vite logo" />
        </a>
        <a href="https://react.dev" target="_blank">
          <img src={reactLogo} className="logo react" alt="React logo" />
        </a>
        <a href="https://hono.dev/" target="_blank">
          <img src={honoLogo} className="logo cloudflare" alt="Hono logo" />
        </a>
        <a href="https://workers.cloudflare.com/" target="_blank">
          <img src={cloudflareLogo} className="logo cloudflare" alt="Cloudflare logo" />
        </a>
      </div>
      <h1>Vite + React + Hono + Cloudflare</h1>
      <div className="card">
        <Button
          variant="secondary"
          onClick={() => setCount((count) => count + 1)}
          aria-label="increment"
        >
          count is {count}
        </Button>
        <p>
          Edit <code>src/ui/App.tsx</code> and save to test HMR
        </p>
      </div>
      <div className="card">
        <Button
          type="button"
          disabled={checking}
          onClick={() => {
            void Promise.all([ping.refetch(), version.refetch()]);
          }}
        >
          {checking ? "Checking API…" : "Check API connection"}
        </Button>
        <p aria-live="polite" data-testid="api-connection">
          {checking
            ? "Checking connection…"
            : failed
              ? "API unavailable. Try again."
              : ping.data && version.data
                ? `Connected: ${version.data.apiVersion}, server ${version.data.applicationVersion}, minimum client ${version.data.minimumClientVersion}`
                : "API connection not checked."}
        </p>
      </div>
      <TelemetryConsent />
      <p className="read-the-docs">Click on the logos to learn more</p>
    </main>
  );
}

export default App;
