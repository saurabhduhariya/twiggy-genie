import {
  operations,
  TransportFailure,
  type Operation,
  type Args,
  type Result,
  type Frame,
  type Prompt,
  type TurnInput,
} from "../index";

type Reply<K extends Operation> = K extends "turn" | "events" ? Result<K>[] : Result<K>;
export type Step<K extends Operation = Operation> = {
  op: K;
  args: Args<K>;
  reply?: Reply<K>;
  failure?: TransportFailure;
};
export function step<K extends Operation>(
  op: K,
  args: Args<K>,
  reply: Reply<K>,
  failure?: TransportFailure,
): Step<K> {
  return failure ? { op, args, reply, failure } : { op, args, reply };
}
export function reject<K extends Operation>(
  op: K,
  args: Args<K>,
  failure: TransportFailure,
): Step<K> {
  return { op, args, failure };
}
export function same(a: unknown, b: unknown) {
  const normalize = (_: string, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x;
  return JSON.stringify(a, normalize) === JSON.stringify(b, normalize);
}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
// Fixture diagnostics only. Runtime authorization remains server-side.
export function validateFrames(input: TurnInput, frames: Frame[], interrupted = false) {
  const start = frames[0];
  if (!start && interrupted) return;
  check(
    start?.type === "started" &&
      start.payload.requestId === input.requestId &&
      start.payload.version === (input.expectedVersion ?? 0) &&
      (!input.conversationId || start.payload.conversationId === input.conversationId),
    "started correlation",
  );
  const calls = new Map<string, string>();
  let prompt: Prompt | null = null;
  let failed = false;
  for (const [i, f] of frames.entries()) {
    check(f.seq === i + 1 && f.turnId === start.turnId, "frame sequence");
    switch (f.type) {
      case "started":
        check(i === 0, "duplicate start");
        break;
      case "tool_started":
        check(!calls.has(f.payload.callId), "duplicate call");
        calls.set(f.payload.callId, f.payload.tool);
        break;
      case "tool_finished":
        check(calls.get(f.payload.callId) === f.payload.tool, "unpaired trace");
        calls.delete(f.payload.callId);
        break;
      case "question":
      case "preview":
        check(!prompt && f.payload.prompt.ref !== f.turnId, "invalid prompt");
        prompt = f.payload.prompt;
        break;
      case "error":
        check(f.payload.error.requestId === input.requestId, "error correlation");
        failed = true;
        break;
      case "done":
        check(
          !interrupted &&
            i === frames.length - 1 &&
            !calls.size &&
            f.payload.conversationId === start.payload.conversationId &&
            f.payload.version === start.payload.version + 1,
          "invalid completion",
        );
        if (f.payload.outcome === "done")
          check(
            !failed &&
              same(prompt, f.payload.prompt?.kind === "recommend" ? null : f.payload.prompt),
            "inconsistent prompt",
          );
        break;
    }
  }
  check(interrupted || frames.at(-1)?.type === "done", "missing done");
}
export function validateScript(script: readonly Step[], now: number) {
  let pending: Prompt | null = null;
  let version = 0;
  let cartVersion = 0;
  for (const s of script) {
    const spec = operations[s.op];
    spec.args.parse(s.args);
    if (s.failure) TransportFailure.parse(s.failure);
    if (!("reply" in s)) {
      check(s.failure, "missing result");
      continue;
    }
    if (s.op !== "turn" && s.op !== "events") {
      spec.result.parse(s.reply);
      continue;
    }
    check(Array.isArray(s.reply), "stream expected");
    for (const item of s.reply) spec.result.parse(item);
    if (s.op === "events") continue;
    const [input] = operations.turn.args.parse(s.args);
    const frames = s.reply.map((f) => operations.turn.result.parse(f));
    validateFrames(input, frames, !!s.failure);
    check(
      input.replyTo === pending?.ref && (input.expectedVersion ?? 0) === version,
      "stale reference",
    );
    const kind = input.action?.kind;
    if (kind === "first" || kind === "extra")
      check(kind === pending?.kind, "incorrect approval stage");
    for (const f of frames) {
      if (f.type === "cart") {
        check(f.payload.cart.version >= cartVersion, "cart went backwards");
        cartVersion = f.payload.cart.version;
      }
      if (f.type === "preview") {
        const p = f.payload.prompt;
        check(
          p.preview.cart.version === cartVersion && Date.parse(p.preview.expiresAt) > now,
          "invalid preview",
        );
        if (p.kind === "extra")
          check(
            kind === "first" &&
              pending?.kind === "first" &&
              pending.ref !== p.ref &&
              same(pending.preview, p.preview),
            "invalid extra stage",
          );
      }
      if (f.type === "order" && f.payload.order.status === "PLACED") {
        check(
          pending &&
            (pending.kind === "first" || pending.kind === "extra") &&
            kind === (pending.preview.requiresExtra ? "extra" : "first") &&
            pending.preview.cart.totalPaise === f.payload.order.totalPaise,
          "missing approval",
        );
      }
      if (f.type === "done") {
        pending = f.payload.prompt;
        version = f.payload.version;
      }
    }
  }
}
