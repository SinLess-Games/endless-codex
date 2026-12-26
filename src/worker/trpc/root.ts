import {
  authorityProductRouter,
  aiProductRouter,
  campaignProductRouter,
  characterProductRouter,
  inventoryProductRouter,
} from "@/worker/trpc/routers/product-authorization";
import { systemRouter } from "@/worker/trpc/routers";
import { createCallerFactory, router } from "@/worker/trpc/trpc";

export const appRouter = router({
  system: systemRouter,
  ai: aiProductRouter,
  campaigns: campaignProductRouter,
  characters: characterProductRouter,
  inventory: inventoryProductRouter,
  authorization: authorityProductRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
