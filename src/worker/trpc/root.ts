import { systemRouter } from "@/worker/trpc/routers";
import { createCallerFactory, router } from "@/worker/trpc/trpc";

export const appRouter = router({
  system: systemRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
