import {
  operations,
  type Args,
  type Operation,
  type Result,
  type Session,
  type TwiggyTransport,
} from "@twiggy/contracts";
import { now, same, validateScript, type Step } from "@twiggy/contracts/fixtures";

// Each player owns one immutable sequence. No generated commerce responses.
export function createPlayback(script: readonly Step[]): TwiggyTransport {
  validateScript(script, now);
  let cursor = 0;
  const listeners = new Set<(s: Session) => void>();
  const requests = new Map<string, string>();
  function take<K extends Operation>(op: K, values: unknown[]) {
    const signal = values.at(-1) instanceof AbortSignal ? (values.pop() as AbortSignal) : undefined;
    if (values.at(-1) === undefined && values.length) values.pop();
    if (signal?.aborted) throw { kind: "aborted" };
    const current = script[cursor];
    if (!current || current.op !== op) throw new Error(`Unexpected mock operation: ${op}`);
    const args = operations[op].args.parse(values);
    let requestId: string | undefined;
    if (op === "turn") {
      const [input] = operations.turn.args.parse(args);
      const [expected] = operations.turn.args.parse(current.args);
      if (
        requests.has(input.requestId) ||
        !same({ ...input, requestId: expected.requestId }, expected)
      )
        throw new Error("Unexpected or repeated turn");
      requests.set(input.requestId, expected.requestId);
      requestId = input.requestId;
    } else if (
      !same(op === "lookupTurn" ? [requests.get(String(args[0])) ?? args[0]] : args, current.args)
    )
      throw new Error(`Unexpected mock arguments for ${op}`);
    cursor++;
    return { current, signal, requestId };
  }
  function single<K extends Exclude<Operation, "events" | "turn">>(op: K) {
    return async (...args: [...Args<K>, signal?: AbortSignal]): Promise<Result<K>> => {
      const { current } = take(op, args);
      if (current.failure) throw current.failure;
      const result = operations[op].result.parse(structuredClone(current.reply));
      if (op === "signIn" || op === "signUp" || op === "signOut") {
        const session: Session =
          op === "signOut" ? { state: "anonymous" } : operations.session.result.parse(result);
        for (const listener of listeners) listener(session);
      }
      if (op === "conversation") {
        const conversation = operations.conversation.result.parse(result);
        for (const t of conversation.turns) {
          for (const [actual, fixture] of requests)
            if (t.requestId === fixture) {
              t.requestId = actual;
              break;
            }
        }
        return conversation as Result<K>;
      }
      return result as Result<K>;
    };
  }
  function stream<K extends "turn" | "events">(op: K) {
    return async function* (...args: [...Args<K>, signal?: AbortSignal]): AsyncIterable<Result<K>> {
      const { current, requestId, signal } = take(op, args);
      if (Array.isArray(current.reply))
        for (const item of current.reply) {
          await new Promise((resolve) => setTimeout(resolve, 25));
          if (signal?.aborted) throw { kind: "aborted" };
          const event = operations[op].result.parse(structuredClone(item));
          if (requestId && "type" in event) {
            if (event.type === "started") event.payload.requestId = requestId;
            if (event.type === "error") event.payload.error.requestId = requestId;
          }
          yield event as Result<K>;
        }
      if (current.failure) throw current.failure;
    };
  }
  return {
    session: single("session"),
    signIn: single("signIn"),
    signUp: single("signUp"),
    signOut: single("signOut"),
    requestReset: single("requestReset"),
    updatePassword: single("updatePassword"),
    profile: single("profile"),
    saveProfile: single("saveProfile"),
    addresses: single("addresses"),
    addAddress: single("addAddress"),
    replaceAddress: single("replaceAddress"),
    archiveAddress: single("archiveAddress"),
    search: single("search"),
    menu: single("menu"),
    cart: single("cart"),
    resetCart: single("resetCart"),
    conversation: single("conversation"),
    lookupTurn: single("lookupTurn"),
    orders: single("orders"),
    order: single("order"),
    grants: single("grants"),
    issueGrant: single("issueGrant"),
    revokeGrant: single("revokeGrant"),
    turn: stream("turn"),
    events: stream("events"),
    onSession(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
