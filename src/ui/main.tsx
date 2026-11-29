import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/ui/lib/trpc";
import { NativeStartup } from "@/ui/startup/NativeStartup";
import "./index.css";

const loadApp = () => import("./App.tsx");
const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Endless Codex failed to initialize: root element not found.");

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <NativeStartup load={loadApp} native={isTauri()} />
    </QueryClientProvider>
  </StrictMode>,
);
