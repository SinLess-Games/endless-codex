/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FARO_ENABLED?: string;
  readonly VITE_FARO_URL?: string;
  readonly VITE_FARO_ENVIRONMENT?: string;
}
