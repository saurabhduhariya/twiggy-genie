import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Profile, TwiggyTransport } from "@twiggy/contracts";
import { now, validateScript } from "@twiggy/contracts/fixtures";
import { createPlayback } from "../dev/playback";
import { r2Scenarios } from "../dev/r2Scenarios";
import { normalizePathname, resolveEffectiveRoute } from "../navigation/router";
import {
  formatAuthError,
  isAbortedError,
  isProfileRequiredError,
  isVersionConflictError,
  normalizeError,
} from "./errors";
import { LoginScreen } from "./LoginScreen";
import { PasswordResetScreen } from "./PasswordResetScreen";
import { SessionProvider } from "./SessionContext";
import { SignupScreen } from "./SignupScreen";
import { VerificationPendingScreen } from "./VerificationPendingScreen";

const validProfile: Profile = {
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
  addressId: "00000000-0000-4000-8000-000000000001",
  version: 1,
};

describe("R2 protected route resolution", () => {
  it("blocks protected views while session is loading", () => {
    expect(resolveEffectiveRoute("/chat", "loading", "idle", null)).toEqual({
      kind: "loading",
      label: "Checking your session…",
    });
  });

  it("redirects anonymous users from protected routes to /login while allowing public auth routes", () => {
    const anon = { state: "anonymous" } as const;
    expect(resolveEffectiveRoute("/chat", anon, "idle", null)).toEqual({
      kind: "route",
      path: "/login",
    });
    expect(resolveEffectiveRoute("/profile", anon, "idle", null)).toEqual({
      kind: "route",
      path: "/login",
    });
    expect(resolveEffectiveRoute("/setup", anon, "idle", null)).toEqual({
      kind: "route",
      path: "/login",
    });
    expect(resolveEffectiveRoute("/orders", anon, "idle", null)).toEqual({
      kind: "route",
      path: "/login",
    });
    expect(resolveEffectiveRoute("/settings/mcp", anon, "idle", null)).toEqual({
      kind: "route",
      path: "/login",
    });
    expect(resolveEffectiveRoute("/signup", anon, "idle", null)).toEqual({
      kind: "route",
      path: "/signup",
    });
    expect(resolveEffectiveRoute("/reset", anon, "idle", null)).toEqual({
      kind: "route",
      path: "/reset",
    });
  });

  it("locks verificationPending users out of protected views", () => {
    const pending = { state: "verificationPending", email: "demo@example.invalid" } as const;
    expect(resolveEffectiveRoute("/chat", pending, "idle", null)).toEqual({
      kind: "route",
      path: "/verify",
    });
    expect(resolveEffectiveRoute("/setup", pending, "idle", null)).toEqual({
      kind: "route",
      path: "/verify",
    });
    expect(resolveEffectiveRoute("/login", pending, "idle", null)).toEqual({
      kind: "route",
      path: "/login",
    });
  });

  it("enforces required setup and fails closed on profile load error", () => {
    const authed = { state: "authenticated", email: "demo@example.invalid" } as const;
    expect(resolveEffectiveRoute("/chat", authed, "loading", null)).toEqual({
      kind: "loading",
      label: "Loading your dietary profile…",
    });
    expect(resolveEffectiveRoute("/chat", authed, "error", null)).toEqual({
      kind: "profileError",
    });
    expect(resolveEffectiveRoute("/chat", authed, "setupRequired", null)).toEqual({
      kind: "route",
      path: "/setup",
    });
    expect(
      resolveEffectiveRoute("/chat", authed, "ready", { ...validProfile, addressId: null }),
    ).toEqual({
      kind: "route",
      path: "/setup",
    });
    expect(resolveEffectiveRoute("/profile", authed, "ready", validProfile)).toEqual({
      kind: "route",
      path: "/profile",
    });
    expect(resolveEffectiveRoute("/login", authed, "ready", validProfile)).toEqual({
      kind: "route",
      path: "/chat",
    });
  });

  it("normalizes unknown paths safely to /chat", () => {
    expect(normalizePathname("/login/")).toBe("/login");
    expect(normalizePathname("/settings/mcp")).toBe("/settings/mcp");
    expect(normalizePathname("/unknown-path")).toBe("/chat");
  });
});

describe("R2 auth and transport error normalization", () => {
  it("formats generic auth errors and distinguishes PROFILE_REQUIRED and VERSION_CONFLICT", () => {
    const invalid = normalizeError({
      kind: "auth",
      code: "invalid",
      message: "raw",
    });
    expect(formatAuthError(invalid)).toContain("Email or password is incorrect");

    const rateLimited = normalizeError({
      kind: "auth",
      code: "rate_limited",
      message: "slow down",
    });
    expect(formatAuthError(rateLimited)).toContain("Too many attempts");

    const offline = normalizeError({ kind: "offline" });
    expect(offline.kind).toBe("transport");

    expect(isAbortedError({ kind: "aborted" })).toBe(true);

    const profileReq = {
      error: {
        code: "PROFILE_REQUIRED",
        message: "Setup needed",
        retryable: false,
        requestId: "00000000-0000-4000-8000-000000000090",
      },
    };
    const other404 = {
      error: {
        code: "NOT_FOUND",
        message: "Missing",
        retryable: false,
        requestId: "00000000-0000-4000-8000-000000000091",
      },
    };
    expect(isProfileRequiredError(profileReq)).toBe(true);
    expect(isProfileRequiredError(other404)).toBe(false);

    const conflict = {
      error: {
        code: "VERSION_CONFLICT",
        message: "Stale",
        retryable: false,
        requestId: "00000000-0000-4000-8000-000000000092",
      },
    };
    expect(isVersionConflictError(conflict)).toBe(true);
  });
});

describe("R2 auth screens and scenarios", () => {
  it("validates all R2 development fixture scripts against frozen shared schemas", () => {
    for (const script of Object.values(r2Scenarios)) {
      expect(() => validateScript(script, now)).not.toThrow();
    }
  });

  it("renders accessible auth screens with proper labels and autocomplete attributes", () => {
    const transport: TwiggyTransport = createPlayback(r2Scenarios.reset);
    const noop = () => {};

    const loginHtml = renderToStaticMarkup(
      <SessionProvider transport={transport}>
        <LoginScreen onNavigate={noop} />
      </SessionProvider>,
    );
    expect(loginHtml).toMatch(/autocomplete="email"/i);
    expect(loginHtml).toMatch(/autocomplete="current-password"/i);
    expect(loginHtml).toContain("Sign in");

    const signupHtml = renderToStaticMarkup(
      <SessionProvider transport={transport}>
        <SignupScreen onNavigate={noop} />
      </SessionProvider>,
    );
    expect(signupHtml).toMatch(/autocomplete="new-password"/i);
    expect(signupHtml).toContain("Create account");

    const verifyHtml = renderToStaticMarkup(
      <VerificationPendingScreen email="long.address+tag@example.invalid" onNavigate={noop} />,
    );
    expect(verifyHtml).toContain("long.address+tag@example.invalid");
    expect(verifyHtml).toContain("Check your email");

    const resetHtml = renderToStaticMarkup(
      <SessionProvider transport={transport}>
        <PasswordResetScreen onNavigate={noop} />
      </SessionProvider>,
    );
    expect(resetHtml).toContain("Send reset link");
    expect(resetHtml).not.toContain("Verified recovery session required");
  });
});
