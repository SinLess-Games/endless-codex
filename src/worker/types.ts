import type { ErrorCode } from "@/worker/lib/errors/catalog";
import type { WorkerConfig } from "@/worker/config/environment";
import type { RequestContext } from "@/worker/lib/request/context";
import type { RequestDeadline } from "@/worker/lib/request/deadline";

export type WorkerAppEnv = {
  Bindings: Env;
  Variables: {
    requestId: string;
    config: WorkerConfig;
    deadline: RequestDeadline;
    allowReadMethods: boolean;
    errorCode: ErrorCode;
    requestContext: RequestContext;
  };
};
