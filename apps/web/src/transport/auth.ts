import { createClient, type AuthError, type Session as AuthSession } from "@supabase/supabase-js";
import { operations, Session, type Args } from "@twiggy/contracts";

export type PublicAuthConfig = { url: string; key: string };
type Credentials = Args<"signIn">[0];
const anonymous: Session = { state: "anonymous" };
const aborted = () => ({ kind: "aborted" }) as const;

function checked(signal?: AbortSignal) {
  if (signal?.aborted) throw aborted();
}
function authFailure(code: "invalid" | "unverified" | "rate_limited" | "unavailable") {
  return { kind: "auth", code, message: "Authentication could not be completed." } as const;
}
function providerFailure(error: AuthError) {
  if (error.code === "email_not_confirmed") return authFailure("unverified");
  if (error.status === 429) return authFailure("rate_limited");
  if (error.status && [400, 401, 403, 422].includes(error.status)) return authFailure("invalid");
  return authFailure("unavailable");
}

export function createBrowserAuth(config: PublicAuthConfig) {
  const { auth } = createClient(config.url, config.key, {
    auth: {
      persistSession: false,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
    global: {
      fetch(input, init) {
        const deadline = AbortSignal.timeout(12000);
        return fetch(input, {
          ...init,
          redirect: "error",
          credentials: "omit",
          signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
        });
      },
    },
  });

  const listeners = new Set<(session: Session) => void>();
  let identity: string | null = null;
  let account = new AbortController();
  let session: Session = anonymous;
  let writing = false;
  let signedOut = false;
  let generation = 0;
  let queue: Promise<unknown> = Promise.resolve();

  function publish(next: Session, subject: string | null) {
    if (identity !== subject) {
      account.abort();
      account = new AbortController();
      identity = subject;
    }
    if (JSON.stringify(session) === JSON.stringify(next)) return;
    session = next;
    for (const listener of listeners) listener(next);
  }

  function publishSdk(value: AuthSession | null) {
    if (!value?.user.email || !value.user.email_confirmed_at || value.user.is_anonymous) {
      publish(anonymous, null);
      return;
    }
    const confirmed = Session.safeParse({ state: "authenticated", email: value.user.email });
    if (!confirmed.success) throw authFailure("unavailable");
    publish(confirmed.data, value.user.id);
  }

  auth.onAuthStateChange((event, value) => {
    if (writing || signedOut || event === "INITIAL_SESSION") return;
    publishSdk(value);
  });

  function mutate<T>(
    signal: AbortSignal | undefined,
    operation: (usable: () => void) => Promise<T>,
  ) {
    const sequence = ++generation;
    const usable = () => {
      checked(signal);
      if (sequence !== generation) throw aborted();
    };
    const task = queue.then(async () => {
      usable();
      writing = true;
      try {
        return await operation(usable);
      } finally {
        writing = false;
      }
    });
    queue = task.catch(() => {});
    return task;
  }

  function enter(kind: "signIn" | "signUp", credentials: Credentials, signal?: AbortSignal) {
    const [input] = operations[kind].args.parse([credentials]);
    return mutate(signal, async (usable) => {
      const result =
        kind === "signIn"
          ? await auth.signInWithPassword(input)
          : await auth.signUp({
              ...input,
              options: { emailRedirectTo: `${location.origin}/login` },
            });
      try {
        usable();
      } catch (error) {
        if (result.data.session) await auth.signOut({ scope: "local" }).catch(() => {});
        throw error;
      }
      if (result.error) throw providerFailure(result.error);
      if (result.data.session) {
        signedOut = false;
        publishSdk(result.data.session);
      } else if (kind === "signUp") {
        publish(Session.parse({ state: "verificationPending", email: input.email }), null);
      } else {
        throw authFailure("unverified");
      }
      return session;
    });
  }

  return {
    async session(signal?: AbortSignal) {
      checked(signal);
      const epoch = generation;
      const result = await auth.getSession();
      checked(signal);
      if (epoch !== generation) throw aborted();
      if (result.error) throw providerFailure(result.error);
      if (result.data.session && !signedOut) publishSdk(result.data.session);
      return Session.parse(session);
    },
    onSession(listener: (value: Session) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    signIn: (credentials: Credentials, signal?: AbortSignal) =>
      enter("signIn", credentials, signal),
    signUp: (credentials: Credentials, signal?: AbortSignal) =>
      enter("signUp", credentials, signal),
    signOut(signal?: AbortSignal) {
      checked(signal);
      // Fence commerce immediately, even while the Auth provider revokes refresh.
      signedOut = true;
      publish(anonymous, null);
      return mutate(signal, async (usable) => {
        const { error } = await auth.signOut({ scope: "local" });
        usable();
        if (error) throw providerFailure(error);
      });
    },
    requestReset(email: string, signal?: AbortSignal) {
      const [value] = operations.requestReset.args.parse([email]);
      return mutate(signal, async (usable) => {
        const { error } = await auth.resetPasswordForEmail(value, {
          redirectTo: `${location.origin}/reset`,
        });
        usable();
        if (error && ![400, 404, 422].includes(error.status ?? 0)) throw providerFailure(error);
      });
    },
    updatePassword(password: string, signal?: AbortSignal) {
      const [value] = operations.updatePassword.args.parse([password]);
      return mutate(signal, async (usable) => {
        if (!identity) throw authFailure("unverified");
        const { data, error } = await auth.getUser();
        usable();
        if (error) throw providerFailure(error);
        if (data.user?.id !== identity || !data.user.email_confirmed_at)
          throw authFailure("unverified");
        const update = await auth.updateUser({ password: value });
        usable();
        if (update.error) throw providerFailure(update.error);
      });
    },
    async access(signal?: AbortSignal) {
      checked(signal);
      const controller = account;
      const subject = identity;
      if (!subject) throw authFailure("invalid");
      const result = await auth.getSession();
      const scoped = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      checked(scoped);
      if (result.error) throw providerFailure(result.error);
      const active = result.data.session;
      if (!active || active.user.id !== subject || !active.access_token)
        throw authFailure("invalid");
      return { token: active.access_token, signal: scoped };
    },
  };
}
