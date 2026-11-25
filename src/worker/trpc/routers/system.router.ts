import { API_VERSION } from "@/shared/constants/api";
import { APPLICATION_VERSION, MINIMUM_CLIENT_VERSION } from "@/shared/constants/application";
import { EmptySystemInputDto, PingResponseDto, VersionResponseDto } from "@/shared/dto";
import { publicProcedure, router } from "@/worker/trpc/trpc";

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
      return {
        apiVersion: API_VERSION,
        applicationVersion: APPLICATION_VERSION,
        minimumClientVersion: MINIMUM_CLIENT_VERSION,
      };
    }),
});
