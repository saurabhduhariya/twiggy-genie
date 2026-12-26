import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { TwiggyTransport } from "@twiggy/contracts";
import {
  createSessionController,
  type SessionActions,
  type SessionSnapshot,
} from "./sessionStore";

export type SessionContextValue = SessionSnapshot & SessionActions;

const SessionContext = createContext<SessionContextValue | null>(null);

type SessionProviderProps = {
  transport: TwiggyTransport;
  createId?: () => string;
  children: ReactNode;
};

export function SessionProvider({
  transport,
  createId,
  children,
}: SessionProviderProps) {
  const controller = useMemo(
    () => createSessionController(transport, createId),
    [transport, createId],
  );

  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  useEffect(() => {
    controller.start();
    return () => {
      controller.dispose();
    };
  }, [controller]);

  const value = useMemo<SessionContextValue>(
    () => ({
      ...snapshot,
      transport: controller.transport,
      createId: controller.createId,
      signIn: controller.signIn,
      signUp: controller.signUp,
      signOut: controller.signOut,
      requestReset: controller.requestReset,
      retrySession: controller.retrySession,
      reloadProfile: controller.reloadProfile,
      saveProfile: controller.saveProfile,
      loadAddresses: controller.loadAddresses,
      addAddress: controller.addAddress,
      replaceAddress: controller.replaceAddress,
      archiveAddress: controller.archiveAddress,
      loadCart: controller.loadCart,
      resetCart: controller.resetCart,
      applyCartSnapshot: controller.applyCartSnapshot,
    }),
    [snapshot, controller],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}
