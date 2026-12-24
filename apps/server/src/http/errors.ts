import type { ErrorRequestHandler } from "express";
import { randomUUID } from "node:crypto";
import { ApiError } from "./contracts.ts";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(status: number, code: string, message: string, retryable = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}
export const unauthorized = () =>
  new HttpError(401, "UNAUTHENTICATED", "Invalid or expired credential");
export const forbidden = () => new HttpError(403, "FORBIDDEN", "Credential lacks permission");
export const unavailable = () =>
  new HttpError(503, "UNAVAILABLE", "Service temporarily unavailable", true);
export const notFound = () => new HttpError(404, "NOT_FOUND", "Resource not found");
export const conflict = () => new HttpError(409, "VERSION_CONFLICT", "Resource version changed");

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  let failure: HttpError;
  if (error instanceof HttpError) failure = error;
  else if (error?.type === "entity.too.large")
    failure = new HttpError(413, "INVALID_REQUEST", "Request body too large");
  else if (error?.type === "entity.parse.failed" || error?.status === 400) {
    failure = new HttpError(400, "INVALID_REQUEST", "Invalid request");
  } else failure = unavailable();
  if (failure.status === 401) res.set("WWW-Authenticate", "Bearer");
  if (failure.status === 429) res.set("Retry-After", "60");
  res
    .set("Cache-Control", "no-store")
    .status(failure.status)
    .json(
      ApiError.parse({
        error: {
          code: failure.code,
          message: failure.message,
          retryable: failure.retryable,
          requestId: res.locals.requestId ?? randomUUID(),
        },
      }),
    );
};
