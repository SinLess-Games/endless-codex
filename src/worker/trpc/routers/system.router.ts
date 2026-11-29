import { memoToken } from "@/worker/lib/cache/request-memo";
import { API_VERSION } from "@/shared/constants/api";
import { APPLICATION_VERSION, MINIMUM_CLIENT_VERSION } from "@/shared/constants/application";
import { EmptySystemInputDto, PingResponseDto, VersionResponseDto } from "@/shared/dto";
import { publicProcedure, router } from "@/worker/trpc/trpc";

const versionToken = memoToken<{
  apiVersion: typeof API_VERSION;
  applicationVersion: typeof APPLICATION_VERSION;
  minimumClientVersion: typeof MINIMUM_CLIENT_VERSION;
}>();
export const systemRouter = router({
  ping: publicProcedure
    .input(EmptySystemInputDto)
    .output(PingResponseDto)
    .query(({ ctx }) => {
      ctx.deadline.throwIfAborted();
      return { message: "pong" as const, timestamp: new Date().toISOString() };
    }),
  version: publicProcedure
    .input(EmptySystemInputDto)
    .output(VersionResponseDto)
    .query(({ ctx }) => {
      ctx.deadline.throwIfAborted();
      return ctx.memo.get(versionToken, () => ({
        apiVersion: API_VERSION,
        applicationVersion: APPLICATION_VERSION,
        minimumClientVersion: MINIMUM_CLIENT_VERSION,
      }));
    }),
});
