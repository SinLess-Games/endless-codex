export const publicRoutes = {
  "/": "Home",
  "/features": "Features",
  "/systems": "Game Systems",
  "/pricing": "Pricing",
  "/downloads": "Downloads",
  "/community": "Community",
  "/roadmap": "Roadmap",
  "/changelog": "Changelog",
  "/help": "Help Center",
  "/status": "Service Status",
  "/about": "About",
  "/legal": "Legal",
  "/demo": "Interactive Demo",
  "/login": "Sign In",
  "/register": "Registration",
  "/app": "Application",
  "/admin": "Administration",
} as const;

export type PublicRoute = keyof typeof publicRoutes;

// The native WebView uses fragment paths so opening a page never requires
// the installed asset protocol to provide an HTML history fallback.
export function resolvePublicRoute(
  pathname: string,
  hash: string,
  native: boolean,
): PublicRoute | null {
  const raw = native && hash.startsWith("#/") ? hash.slice(1).split("#", 1)[0] : pathname;
  const path = raw === "/index.html" ? "/" : raw.replace(/\/+$/, "") || "/";
  return Object.hasOwn(publicRoutes, path) ? (path as PublicRoute) : null;
}

export function publicHref(path: PublicRoute, native: boolean): string {
  return native ? "/#" + path : path;
}
