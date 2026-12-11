import { z } from "zod";

export const HealthStatusSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  timestamp: z.string().datetime().optional(),
  uptime: z.number().nonnegative().optional(),
});

export type HealthStatus = z.infer<typeof HealthStatusSchema>;

export const ApiErrorSchema = z.object({
  statusCode: z.number().int(),
  message: z.union([z.string(), z.array(z.string())]),
  error: z.string().optional(),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;

export const UserSummarySchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string().nullable().optional(),
  role: z.string().optional(),
});

export type UserSummary = z.infer<typeof UserSummarySchema>;

export const AuthLoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export type AuthLoginRequest = z.infer<typeof AuthLoginRequestSchema>;

export const AuthLoginResponseSchema = z.object({
  accessToken: z.string().optional(),
  user: UserSummarySchema.optional(),
});

export type AuthLoginResponse = z.infer<typeof AuthLoginResponseSchema>;

export const ContractRegistry = {
  HealthStatus: HealthStatusSchema,
  ApiError: ApiErrorSchema,
  UserSummary: UserSummarySchema,
  AuthLoginRequest: AuthLoginRequestSchema,
  AuthLoginResponse: AuthLoginResponseSchema,
} as const;
