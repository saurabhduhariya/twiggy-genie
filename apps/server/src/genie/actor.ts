import { createHash, timingSafeEqual } from "node:crypto";
import type { Principal } from "../auth/principal.ts";
import { forbidden } from "../http/errors.ts";

const chatAccess = Symbol("verified chat access");
export type ChatActor = Principal & { readonly [chatAccess]: true };

export function authorizeChat(
  principal: Principal,
  runnerHeader: readonly string[] | undefined,
  runnerSecret?: string,
): ChatActor {
  if (principal.channel !== "web") {
    if (
      principal.channel !== "eval" ||
      runnerHeader?.length !== 1 ||
      !runnerSecret ||
      !timingSafeEqual(
        createHash("sha256")
          .update(runnerHeader[0] ?? "")
          .digest(),
        createHash("sha256").update(runnerSecret).digest(),
      )
    )
      throw forbidden();
  }
  return Object.freeze({ ...principal, [chatAccess]: true as const });
}
