import LegalDraft from "./LegalDraft";
import { Button } from "@/components/ui/button";
import { CelestialDivider } from "@/components/ui/celestial-ornament";
import { publicHref, publicRoutes, legalRoutes, type LegalRoute } from "./routes";

// Internal legal drafts must not be included in distributed builds.
const showDraft = import.meta.env.DEV;

export function LegalPage({ route, native }: { route: LegalRoute; native: boolean }) {
  const privacy = route === "/privacy-policy";
  const licensing = route === "/licenses";
  return (
    <section className="site-subpage site-legal">
      <p className="site-eyebrow">Endless Codex · Legal</p>
      <h1>{publicRoutes[route]}</h1>
      <CelestialDivider />
      <div className="site-legal-notice">
        <h2 className="font-heading text-xl font-semibold">Pending approval</h2>
        <p className="mt-2">
          This development preview does not present an adopted{" "}
          {privacy ? "privacy policy" : licensing ? "release attribution register" : "agreement"}.
          An effective date and final publication are pending legal and release approval.
        </p>
        {showDraft && (
          <p className="mt-2">The internal review draft below is available in development only.</p>
        )}
      </div>
      {licensing && showDraft && (
        <a className="site-text-link" href="/licenses/inter-OFL.txt">
          Read the Inter font license
        </a>
      )}
      {showDraft ? (
        <LegalDraft route={route} native={native} />
      ) : (
        <div className="site-legal-document">
          {licensing ? (
            <>
              <h2>Verified bundled notice</h2>
              <p>Inter Variable is distributed under the SIL Open Font License 1.1.</p>
              <p>
                <a className="site-text-link" href="/licenses/inter-OFL.txt">
                  Read the Inter font license
                </a>
              </p>
              <h2>Game content and software acknowledgments</h2>
              <p>
                No game system is currently advertised as playable. Source research does not
                establish permission to distribute a book or its protected material.
                Release-specific game content declarations and third-party software notices remain
                pending verification.
              </p>
            </>
          ) : route === "/eula" ? (
            <>
              <h2>Software licensing and distribution</h2>
              <p>
                Native packages and their final software license are pending release approval. This
                page does not grant a software license or offer an installer.
              </p>
              <p>Independent third-party license rights are not replaced by the proposed EULA.</p>
            </>
          ) : privacy ? (
            <>
              <h2>Development preview and privacy</h2>
              <p>
                Account registration and gameplay are not available in this build. Optional
                performance analytics are controlled separately through the privacy preferences.
                Essential operational and security telemetry may be processed to operate the
                service.
              </p>
              <p>
                Final details about data handling, retention and privacy rights will be provided in
                the approved Privacy Policy before public release.
              </p>
            </>
          ) : (
            <>
              <h2>Development preview and availability</h2>
              <p>
                Endless Codex is in development. Accounts, gameplay and paid subscriptions are not
                available in this build. No agreement acceptance or purchase is collected here.
              </p>
              <p>
                Final eligibility, usage conditions, licensing and purchase terms will be provided
                in the approved Terms of Use before public release.
              </p>
            </>
          )}
        </div>
      )}
      <nav aria-label="Related legal pages" className="flex flex-wrap gap-3">
        {legalRoutes
          .filter((item) => item !== route)
          .map((item) => (
            <Button key={item} asChild variant="outline">
              <a href={publicHref(item, native)}>{publicRoutes[item]}</a>
            </Button>
          ))}
        <Button asChild variant="outline">
          <a href={publicHref("/legal", native)}>Legal overview</a>
        </Button>
        <Button asChild variant="outline">
          <a href={publicHref("/", native)}>Return home</a>
        </Button>
      </nav>
    </section>
  );
}
