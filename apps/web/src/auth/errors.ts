import { ApiError, TransportFailure } from "@twiggy/contracts";

export type NormalizedError =
  | { kind: "auth"; code: "invalid" | "unverified" | "rate_limited" | "unavailable"; message: string }
  | { kind: "api"; code: string; message: string; retryable: boolean; requestId: string }
  | { kind: "transport"; code: "offline" | "aborted" | "invalid_response" | "interrupted"; message: string }
  | { kind: "unknown"; message: string };

const CONFLICT_CODES = new Set([
  "VERSION_CONFLICT",
  "STALE_VERSION",
  "CONFLICT",
  "PROFILE_CONFLICT",
  "ADDRESS_CONFLICT",
]);

export function normalizeError(err: unknown): NormalizedError {
  const parsedApi = ApiError.safeParse(err);
  if (parsedApi.success) {
    const { code, message, retryable, requestId } = parsedApi.data.error;
    return { kind: "api", code, message, retryable, requestId };
  }

  const parsedTransport = TransportFailure.safeParse(err);
  if (parsedTransport.success) {
    const value = parsedTransport.data;
    if ("error" in value) {
      return {
        kind: "api",
        code: value.error.code,
        message: value.error.message,
        retryable: value.error.retryable,
        requestId: value.error.requestId,
      };
    }
    if (value.kind === "auth") {
      return { kind: "auth", code: value.code, message: value.message };
    }
    switch (value.kind) {
      case "offline":
        return {
          kind: "transport",
          code: "offline",
          message: "You appear to be offline. Check your connection and try again.",
        };
      case "aborted":
        return {
          kind: "transport",
          code: "aborted",
          message: "The request was cancelled before it completed.",
        };
      case "invalid_response":
        return {
          kind: "transport",
          code: "invalid_response",
          message: "Received an unexpected response from the server. Please try again.",
        };
      case "interrupted":
        return {
          kind: "transport",
          code: "interrupted",
          message: "The connection was interrupted. Please refresh and try again.",
        };
    }
  }

  if (err instanceof Error && err.message) {
    return { kind: "unknown", message: err.message };
  }
  return { kind: "unknown", message: "An unexpected error occurred. Please try again." };
}

export function formatAuthError(error: NormalizedError): string {
  if (error.kind === "auth") {
    switch (error.code) {
      case "invalid":
        return "Email or password is incorrect. Please check your credentials and try again.";
      case "unverified":
        return "Your email address is not verified yet. Check your inbox for the verification link.";
      case "rate_limited":
        return "Too many attempts. Please wait a moment before trying again.";
      case "unavailable":
        return "Authentication service is temporarily unavailable. Please try again shortly.";
    }
  }
  return error.message;
}

export function isProfileRequiredError(err: unknown): boolean {
  const normalized = normalizeError(err);
  return normalized.kind === "api" && normalized.code === "PROFILE_REQUIRED";
}

export function isVersionConflictError(err: unknown): boolean {
  const normalized = normalizeError(err);
  return normalized.kind === "api" && CONFLICT_CODES.has(normalized.code);
}

export function isAbortedError(err: unknown): boolean {
  const normalized = normalizeError(err);
  return normalized.kind === "transport" && normalized.code === "aborted";
}
