import type { ReactNode } from "react";
import privacy from "../../../docs/privacy-policy.md?raw";
import terms from "../../../docs/terms-of-use.md?raw";
import eula from "../../../docs/eula.md?raw";
import attributions from "../../../docs/attributions.md?raw";
import { publicHref, type LegalRoute } from "./routes";

// Render the limited Markdown syntax used by the repository's internal drafts.
// React escapes all text; raw HTML and arbitrary Markdown URLs are not executed.
function inline(text: string, native: boolean): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) {
      const route =
        link[2] === "./privacy-policy.md"
          ? "/privacy-policy"
          : link[2] === "./terms-of-use.md"
            ? "/terms-of-use"
            : link[2] === "./eula.md"
              ? "/eula"
              : link[2] === "./attributions.md"
                ? "/licenses"
                : null;
      return route ? (
        <a key={index} className="site-text-link" href={publicHref(route, native)}>
          {link[1]}
        </a>
      ) : (
        link[1]
      );
    }
    return part;
  });
}

function cells(line: string) {
  return line
    .trim()
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

export default function LegalDraft({ route, native }: { route: LegalRoute; native: boolean }) {
  const markdown = {
    "/privacy-policy": privacy,
    "/terms-of-use": terms,
    "/eula": eula,
    "/licenses": attributions,
  }[route];
  // Preserve blank lines inside fenced copyright notices.
  const blocks = markdown
    .trim()
    .split(/(^```[^\n]*\n[\s\S]*?^```$)/m)
    .flatMap((part) =>
      part.startsWith("```")
        ? [part]
        : part
            .trim()
            .split(/\r?\n\s*\r?\n/)
            .filter(Boolean),
    );
  return (
    <article className="site-legal-document" aria-label="Internal legal review draft">
      {blocks.map((block, index) => {
        const lines = block.split(/\r?\n/);
        if (block.startsWith("# ")) return null;
        if (block.startsWith("```"))
          return (
            <pre key={index} className="site-legal-code">
              <code>{lines.slice(1, -1).join("\n")}</code>
            </pre>
          );
        if (block.startsWith("#### ")) return <h4 key={index}>{block.slice(5)}</h4>;
        if (block.startsWith("## ")) return <h2 key={index}>{block.slice(3)}</h2>;
        if (block.startsWith("### ")) return <h3 key={index}>{block.slice(4)}</h3>;
        if (block.startsWith("> "))
          return (
            <p key={index} className="site-legal-draft-note">
              {inline(block.slice(2), native)}
            </p>
          );
        if (block.startsWith("- ") && lines.every((line) => line.startsWith("- "))) {
          return (
            <ul key={index}>
              {lines.map((line, i) => (
                <li key={i}>{inline(line.slice(2), native)}</li>
              ))}
            </ul>
          );
        }
        if (block.startsWith("|") && lines.length > 2) {
          return (
            <div
              key={index}
              className="site-legal-table"
              tabIndex={0}
              role="region"
              aria-label={
                route === "/privacy-policy" ? "Proposed retention schedule" : "Attribution table"
              }
            >
              <table>
                <thead>
                  <tr>
                    {cells(lines[0]).map((cell, i) => (
                      <th key={i} scope="col">
                        {inline(cell, native)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lines.slice(2).map((line, i) => (
                    <tr key={i}>
                      {cells(line).map((cell, j) => (
                        <td key={j}>{inline(cell, native)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p
            key={index}
            className={
              block.startsWith("[") && block.endsWith("]") ? "site-legal-draft-note" : undefined
            }
          >
            {inline(block, native)}
          </p>
        );
      })}
    </article>
  );
}
