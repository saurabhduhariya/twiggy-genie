import {
  ApiError,
  ChatEvent,
  OrderEvent,
  operations,
  type TwiggyTransport,
} from "@twiggy/contracts";
import { voiceFormat, VoiceTranscript } from "@twiggy/contracts/voice";
import { createBrowserAuth, type PublicAuthConfig } from "./auth";
import { decodeEvents } from "./sse";

type Validator<T> = { parse(value: unknown): T };
type Payload = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  audio?: Blob;
  headers?: HeadersInit;
};
const invalid = () => ({ kind: "invalid_response" }) as const;
function parse<T>(schema: Validator<T>, value: unknown) {
  try {
    return schema.parse(value);
  } catch {
    throw invalid();
  }
}

function query(params: object) {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const element of value) search.append(name, String(element));
    } else {
      search.set(name, String(value));
    }
  }
  return search.size ? `?${search}` : "";
}

export function createRealTransport(config: PublicAuthConfig): TwiggyTransport {
  const auth = createBrowserAuth(config);

  async function request(path: string, options: Payload, signal?: AbortSignal, stream = false) {
    const access = await auth.access(signal);
    const deadline = stream ? 0 : options.audio ? 25_000 : 12_000;
    const scoped = deadline
      ? AbortSignal.any([access.signal, AbortSignal.timeout(deadline)])
      : access.signal;
    const headers = new Headers(options.headers);
    headers.set("Authorization", `Bearer ${access.token}`);
    headers.set("Accept", stream ? "text/event-stream" : "application/json");
    if (options.body !== undefined) headers.set("Content-Type", "application/json");
    if (options.audio) headers.set("Content-Type", voiceFormat.contentType);
    const init: RequestInit = {
      method: options.method ?? "GET",
      headers,
      signal: scoped,
      redirect: "error",
      mode: "same-origin",
      referrerPolicy: "same-origin",
      cache: "no-store",
      credentials: "omit",
      body: options.audio ?? (options.body === undefined ? null : JSON.stringify(options.body)),
    };
    const response = await fetch(`/api${path}`, init).catch(() => {
      throw {
        kind: access.signal.aborted
          ? "aborted"
          : stream || (options.method && options.method !== "GET")
            ? "interrupted"
            : "offline",
      };
    });
    if (!response.ok) throw parse(ApiError, await body(response, scoped));
    return { response, signal: scoped };
  }

  async function body(response: Response, signal: AbortSignal) {
    if (!/^application\/json(?:;|$)/i.test(response.headers.get("Content-Type") ?? "")) {
      await response.body?.cancel().catch(() => {});
      throw invalid();
    }
    const payload: unknown = await response.json().catch(() => {
      if (signal.aborted) throw { kind: "aborted" };
      throw invalid();
    });
    if (signal.aborted) throw { kind: "aborted" };
    return payload;
  }

  async function json<T>(
    schema: Validator<T>,
    path: string,
    signal?: AbortSignal,
    options: Payload = {},
  ) {
    const reply = await request(path, options, signal);
    return parse(schema, await body(reply.response, reply.signal));
  }

  async function remove(path: string, signal?: AbortSignal) {
    const { response, signal: scoped } = await request(path, { method: "DELETE" }, signal);
    if (scoped.aborted) throw { kind: "aborted" };
    if (response.status !== 204) {
      await response.body?.cancel().catch(() => {});
      throw invalid();
    }
  }

  return {
    session: auth.session,
    onSession: auth.onSession,
    signIn: auth.signIn,
    signUp: auth.signUp,
    signOut: auth.signOut,
    requestReset: auth.requestReset,
    updatePassword: auth.updatePassword,
    profile: (signal) => json(operations.profile.result, "/profile", signal),
    saveProfile(profile, signal) {
      const [body] = parse(operations.saveProfile.args, [profile]);
      return json(operations.saveProfile.result, "/profile", signal, { method: "PUT", body });
    },
    addresses: (signal) => json(operations.addresses.result, "/addresses", signal),
    addAddress(input, key, signal) {
      const [body, id] = parse(operations.addAddress.args, [input, key]);
      return json(operations.addAddress.result, "/addresses", signal, {
        method: "POST",
        headers: { "Idempotency-Key": id },
        body,
      });
    },
    replaceAddress(id, input, signal) {
      const [address, body] = parse(operations.replaceAddress.args, [id, input]);
      return json(operations.replaceAddress.result, `/addresses/${address}`, signal, {
        method: "PUT",
        body,
      });
    },
    archiveAddress(id, version, signal) {
      const [address, expected] = parse(operations.archiveAddress.args, [id, version]);
      return remove(`/addresses/${address}${query({ version: expected })}`, signal);
    },
    search(filter, signal) {
      const [params] = parse(operations.search.args, [filter]);
      return json(operations.search.result, `/restaurants${query(params)}`, signal);
    },
    menu(id, filter, signal) {
      const [restaurant, params] = parse(operations.menu.args, [id, filter]);
      return json(
        operations.menu.result,
        `/restaurants/${restaurant}/menu${query(params)}`,
        signal,
      );
    },
    cart: (signal) => json(operations.cart.result, "/cart", signal),
    resetCart(version, signal) {
      const [expectedVersion] = parse(operations.resetCart.args, [version]);
      return json(operations.resetCart.result, "/cart/reset", signal, {
        method: "POST",
        body: { expectedVersion },
      });
    },
    transcribeVoice(audio, signal) {
      return json(VoiceTranscript, voiceFormat.path, signal, { method: "POST", audio });
    },
    async *turn(input, signal) {
      const [body] = parse(operations.turn.args, [input]);
      const timeout = AbortSignal.timeout(75_000);
      const scoped = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const reply = await request("/chat/turns", { method: "POST", body }, scoped, true);
        for await (const item of decodeEvents(reply.response, reply.signal))
          yield parse(ChatEvent, item).data;
      } catch (error) {
        if (timeout.aborted && !signal?.aborted) throw { kind: "interrupted" };
        throw error;
      }
    },
    conversation(id, signal) {
      const [conversation] = parse(operations.conversation.args, [id]);
      return json(operations.conversation.result, `/chat/${conversation}`, signal);
    },
    lookupTurn(id, signal) {
      const [receipt] = parse(operations.lookupTurn.args, [id]);
      return json(operations.lookupTurn.result, `/chat/requests/${receipt}`, signal);
    },
    orders(input, signal) {
      const [params] = parse(operations.orders.args, [input]);
      return json(operations.orders.result, `/orders${query(params)}`, signal);
    },
    async order(id, signal) {
      const [order] = parse(operations.order.args, [id]);
      const result = await json(operations.order.result, `/orders/${order}`, signal);
      if (result.id !== order) throw invalid();
      return result;
    },
    async *events(id, afterSeq, signal) {
      const [order, cursor] = parse(operations.events.args, [id, afterSeq]);
      const reply = await request(
        `/orders/${order}/events`,
        {
          headers: { "Last-Event-ID": String(cursor) },
        },
        signal,
        true,
      );
      for await (const item of decodeEvents(reply.response, reply.signal))
        yield parse(OrderEvent, item).data;
    },
    grants: (signal) => json(operations.grants.result, "/tokens", signal),
    issueGrant: (signal) =>
      json(operations.issueGrant.result, "/tokens", signal, { method: "POST", body: {} }),
    revokeGrant(id, signal) {
      const [grant] = parse(operations.revokeGrant.args, [id]);
      return remove(`/tokens/${grant}`, signal);
    },
  };
}
