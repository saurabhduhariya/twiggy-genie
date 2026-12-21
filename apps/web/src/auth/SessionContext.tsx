import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  Address,
  Cart,
  Profile,
  Session,
  TwiggyTransport,
} from "@twiggy/contracts";
import type { ProfileLoadStatus } from "../navigation/router";
import {
  isAbortedError,
  isProfileRequiredError,
  normalizeError,
  type NormalizedError,
} from "./errors";

export type SessionContextValue = {
  session: "loading" | Session;
  sessionError: NormalizedError | null;
  sessionGeneration: number;
  profile: Profile | null;
  profileStatus: ProfileLoadStatus;
  profileError: NormalizedError | null;
  addresses: Address[];
  addressesLoaded: boolean;
  cart: Cart | null;
  previewInvalidationCount: number;
  signIn: (credentials: { email: string; password: string }) => Promise<Session>;
  signUp: (credentials: { email: string; password: string }) => Promise<Session>;
  signOut: () => Promise<void>;
  requestReset: (email: string) => Promise<void>;
  retrySession: () => Promise<void>;
  reloadProfile: () => Promise<Profile | null>;
  saveProfile: (next: Profile) => Promise<Profile>;
  loadAddresses: () => Promise<Address[]>;
  addAddress: (
    input: { label: string; city: Address["city"]; lat: number; lng: number },
    key?: string,
  ) => Promise<Address>;
  replaceAddress: (
    id: string,
    update: { label: string; city: Address["city"]; lat: number; lng: number; version: number },
  ) => Promise<Address>;
  archiveAddress: (id: string, version: number) => Promise<void>;
  loadCart: () => Promise<Cart | null>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

type SessionProviderProps = {
  transport: TwiggyTransport;
  createId?: () => string;
  children: ReactNode;
};

export function SessionProvider({
  transport,
  createId = () => crypto.randomUUID(),
  children,
}: SessionProviderProps) {
  const [session, setSession] = useState<"loading" | Session>("loading");
  const [sessionError, setSessionError] = useState<NormalizedError | null>(null);
  const [sessionGeneration, setSessionGeneration] = useState(0);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileStatus, setProfileStatus] = useState<ProfileLoadStatus>("idle");
  const [profileError, setProfileError] = useState<NormalizedError | null>(null);

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [cart, setCart] = useState<Cart | null>(null);
  const [previewInvalidationCount, setPreviewInvalidationCount] = useState(0);

  const generationRef = useRef(0);
  const controllersRef = useRef<Set<AbortController>>(new Set());
  const internalAuthOpRef = useRef(false);
  const activeAddressIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeAddressIdRef.current = profile?.addressId ?? null;
  }, [profile]);

  const abortAllInFlight = useCallback(() => {
    for (const controller of controllersRef.current) {
      controller.abort();
    }
    controllersRef.current.clear();
  }, []);

  const createController = useCallback(() => {
    const controller = new AbortController();
    controllersRef.current.add(controller);
    const cleanup = () => {
      controllersRef.current.delete(controller);
    };
    return { controller, cleanup };
  }, []);

  const resetAccountScopedState = useCallback(() => {
    abortAllInFlight();
    setProfile(null);
    setProfileStatus("idle");
    setProfileError(null);
    setAddresses([]);
    setAddressesLoaded(false);
    setCart(null);
    setPreviewInvalidationCount(0);
  }, [abortAllInFlight]);

  const advanceGeneration = useCallback(() => {
    const nextGen = generationRef.current + 1;
    generationRef.current = nextGen;
    setSessionGeneration(nextGen);
    resetAccountScopedState();
    return nextGen;
  }, [resetAccountScopedState]);

  const fetchProfileForGeneration = useCallback(
    async (gen: number, options?: { silent?: boolean }): Promise<Profile | null> => {
      if (gen !== generationRef.current) return null;
      if (!options?.silent) {
        setProfileStatus("loading");
      }
      setProfileError(null);
      const { controller, cleanup } = createController();
      try {
        const result = await transport.profile(controller.signal);
        if (gen !== generationRef.current) return null;
        setProfile(result);
        setProfileStatus(result.addressId ? "ready" : "setupRequired");
        return result;
      } catch (err) {
        if (gen !== generationRef.current || isAbortedError(err)) return null;
        if (isProfileRequiredError(err)) {
          setProfile(null);
          setProfileStatus("setupRequired");
          return null;
        }
        setProfile(null);
        setProfileError(normalizeError(err));
        setProfileStatus("error");
        return null;
      } finally {
        cleanup();
      }
    },
    [createController, transport],
  );

  const bootstrapSession = useCallback(async () => {
    const gen = advanceGeneration();
    setSession("loading");
    setSessionError(null);
    const { controller, cleanup } = createController();
    try {
      const current = await transport.session(controller.signal);
      if (gen !== generationRef.current) return;
      setSession(current);
      if (current.state === "authenticated") {
        void fetchProfileForGeneration(gen);
      }
    } catch (err) {
      if (gen !== generationRef.current || isAbortedError(err)) return;
      setSession({ state: "anonymous" });
      setSessionError(normalizeError(err));
    } finally {
      cleanup();
    }
  }, [advanceGeneration, createController, fetchProfileForGeneration, transport]);

  useEffect(() => {
    const unsubscribe = transport.onSession((nextSession) => {
      if (internalAuthOpRef.current) return;
      const gen = advanceGeneration();
      setSession(nextSession);
      setSessionError(null);
      if (nextSession.state === "authenticated") {
        void fetchProfileForGeneration(gen);
      }
    });

    void bootstrapSession();

    return () => {
      unsubscribe();
      abortAllInFlight();
    };
  }, [abortAllInFlight, advanceGeneration, bootstrapSession, fetchProfileForGeneration, transport]);

  const signIn = useCallback(
    async (credentials: { email: string; password: string }): Promise<Session> => {
      const { controller, cleanup } = createController();
      internalAuthOpRef.current = true;
      try {
        const result = await transport.signIn(credentials, controller.signal);
        const gen = advanceGeneration();
        setSession(result);
        setSessionError(null);
        if (result.state === "authenticated") {
          void fetchProfileForGeneration(gen);
        }
        return result;
      } finally {
        internalAuthOpRef.current = false;
        cleanup();
      }
    },
    [advanceGeneration, createController, fetchProfileForGeneration, transport],
  );

  const signUp = useCallback(
    async (credentials: { email: string; password: string }): Promise<Session> => {
      const { controller, cleanup } = createController();
      internalAuthOpRef.current = true;
      try {
        const result = await transport.signUp(credentials, controller.signal);
        const gen = advanceGeneration();
        setSession(result);
        setSessionError(null);
        if (result.state === "authenticated") {
          void fetchProfileForGeneration(gen);
        }
        return result;
      } finally {
        internalAuthOpRef.current = false;
        cleanup();
      }
    },
    [advanceGeneration, createController, fetchProfileForGeneration, transport],
  );

  const signOut = useCallback(async () => {
    const { controller, cleanup } = createController();
    internalAuthOpRef.current = true;
    try {
      await transport.signOut(controller.signal);
      advanceGeneration();
      setSession({ state: "anonymous" });
      setSessionError(null);
    } finally {
      internalAuthOpRef.current = false;
      cleanup();
    }
  }, [advanceGeneration, createController, transport]);

  const requestReset = useCallback(
    async (email: string) => {
      const { controller, cleanup } = createController();
      try {
        await transport.requestReset(email, controller.signal);
      } finally {
        cleanup();
      }
    },
    [createController, transport],
  );

  const reloadProfile = useCallback(async () => {
    return fetchProfileForGeneration(generationRef.current, {
      silent: activeAddressIdRef.current !== null,
    });
  }, [fetchProfileForGeneration]);

  const saveProfile = useCallback(
    async (next: Profile): Promise<Profile> => {
      const gen = generationRef.current;
      const { controller, cleanup } = createController();
      try {
        const saved = await transport.saveProfile(next, controller.signal);
        if (gen !== generationRef.current) return saved;
        setProfile(saved);
        setProfileStatus(saved.addressId ? "ready" : "setupRequired");
        setProfileError(null);
        setPreviewInvalidationCount((count) => count + 1);
        return saved;
      } finally {
        cleanup();
      }
    },
    [createController, transport],
  );

  const loadAddresses = useCallback(async (): Promise<Address[]> => {
    const gen = generationRef.current;
    const { controller, cleanup } = createController();
    try {
      const res = await transport.addresses(controller.signal);
      if (gen !== generationRef.current) return [];
      setAddresses(res.addresses);
      setAddressesLoaded(true);
      return res.addresses;
    } finally {
      cleanup();
    }
  }, [createController, transport]);

  const addAddress = useCallback(
    async (
      input: { label: string; city: Address["city"]; lat: number; lng: number },
      key?: string,
    ): Promise<Address> => {
      const gen = generationRef.current;
      const { controller, cleanup } = createController();
      try {
        const created = await transport.addAddress(input, key ?? createId(), controller.signal);
        if (gen !== generationRef.current) return created;
        setAddresses((prev) => [...prev.filter((a) => a.id !== created.id), created]);
        return created;
      } finally {
        cleanup();
      }
    },
    [createController, createId, transport],
  );

  const replaceAddress = useCallback(
    async (
      id: string,
      update: { label: string; city: Address["city"]; lat: number; lng: number; version: number },
    ): Promise<Address> => {
      const gen = generationRef.current;
      const { controller, cleanup } = createController();
      try {
        const updated = await transport.replaceAddress(id, update, controller.signal);
        if (gen !== generationRef.current) return updated;
        setAddresses((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        if (activeAddressIdRef.current === updated.id) {
          setPreviewInvalidationCount((count) => count + 1);
        }
        return updated;
      } finally {
        cleanup();
      }
    },
    [createController, transport],
  );

  const archiveAddress = useCallback(
    async (id: string, version: number): Promise<void> => {
      const gen = generationRef.current;
      const { controller, cleanup } = createController();
      try {
        await transport.archiveAddress(id, version, controller.signal);
        if (gen !== generationRef.current) return;
        setAddresses((prev) => prev.filter((item) => item.id !== id));
      } finally {
        cleanup();
      }
    },
    [createController, transport],
  );

  const loadCart = useCallback(async (): Promise<Cart | null> => {
    const gen = generationRef.current;
    const { controller, cleanup } = createController();
    try {
      const snapshot = await transport.cart(controller.signal);
      if (gen !== generationRef.current) return null;
      setCart(snapshot);
      return snapshot;
    } finally {
      cleanup();
    }
  }, [createController, transport]);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      sessionError,
      sessionGeneration,
      profile,
      profileStatus,
      profileError,
      addresses,
      addressesLoaded,
      cart,
      previewInvalidationCount,
      signIn,
      signUp,
      signOut,
      requestReset,
      retrySession: bootstrapSession,
      reloadProfile,
      saveProfile,
      loadAddresses,
      addAddress,
      replaceAddress,
      archiveAddress,
      loadCart,
    }),
    [
      session,
      sessionError,
      sessionGeneration,
      profile,
      profileStatus,
      profileError,
      addresses,
      addressesLoaded,
      cart,
      previewInvalidationCount,
      signIn,
      signUp,
      signOut,
      requestReset,
      bootstrapSession,
      reloadProfile,
      saveProfile,
      loadAddresses,
      addAddress,
      replaceAddress,
      archiveAddress,
      loadCart,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
