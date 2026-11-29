import { createRoot } from "react-dom/client";
import { StrictMode } from "react";
import { DesignSystemPreview } from "@/ui/design/DesignSystemPreview";
import "@/ui/index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing preview root");
createRoot(root).render(
  <StrictMode>
    <DesignSystemPreview />
  </StrictMode>,
);
