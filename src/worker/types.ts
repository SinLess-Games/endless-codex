import type { WorkerConfig } from "@/worker/config/environment";

export type WorkerAppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    config: WorkerConfig;
  };
};
