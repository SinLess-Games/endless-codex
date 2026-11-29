import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.tsx";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/ui/lib/trpc";
import "./index.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Endless Codex failed to initialize: root element not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
