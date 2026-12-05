import { z } from "zod";
import { API_PATHS } from "@/shared/constants/api";
import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";

export const BILLING_REVIEW_QUEUED_EVENT = "billing.stripe.expired_invoice_review_queued";

export const MAX_OTLP_BODY_BYTES = 60 * 1024;
export const otlpSignalSchema = z.enum(["metrics", "logs", "traces"]);
export type OtlpSignal = z.infer<typeof otlpSignalSchema>;

const methods = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "CONNECT",
  "TRACE",
  "_OTHER",
] as const;
const routeGroups = ["system", "trpc", "unmatched"] as const;

export const otlpResourceSchema = z.strictObject({
  "service.name": z.literal(SERVICE_NAME),
  "service.version": z.literal(APPLICATION_VERSION),
  "deployment.environment.name": z.enum(["development", "test", "staging", "production"]),
});

export const otlpAttributesSchema = z.strictObject({
  "http.request.method": z.enum(methods).optional(),
  "http.route": z.enum(Object.values(API_PATHS)).optional(),
  "http.response.status_code": z.number().int().min(100).max(599).optional(),
  "endless.route_group": z.enum(routeGroups).optional(),
  "endless.request.outcome": z
    .enum(["success", "client_error", "server_error", "cancelled", "deadline"])
    .optional(),
});

export const otlpEventSchema = z.enum([
  "http.request.started",
  "http.request.completed",
  "http.request.failed",
  "http.request.measurement",
]);

export const otlpSpanNameSchema = z.enum(
  methods.flatMap((method) =>
    [...Object.values(API_PATHS), ...routeGroups].map((route) => `${method} ${route}`),
  ),
);
