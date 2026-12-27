import { randomUUID } from "node:crypto";
import { EventEmitter, once } from "node:events";
import { request as httpRequest, type OutgoingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { voiceFormat, voiceWavHeader } from "../../packages/contracts/src/voice.ts";
import { accessTokenVerifier } from "../../apps/server/src/auth/supabase.ts";
import type { Pool } from "../../apps/server/src/db/pool.ts";
import { groqTranscriber } from "../../apps/server/src/http/voice.ts";
import { createApp } from "../../apps/server/src/main.ts";

const key = "voice-provider-test-key";
const issuer = "https://fixture.supabase.co/auth/v1";
const origin = "https://twiggy.example";
const claims = { iss: issuer, aud: "authenticated", role: "authenticated" };
const registered = new Map<string, string>();
const provider = vi.fn<typeof fetch>();
const verify = accessTokenVerifier(issuer, async (token) => {
  const id = registered.get(token);
  return id ? { ...claims, id } : null;
});
const authQueries = vi.fn(async (sql: string, args?: string[]) => {
  if (sql.startsWith("SELECT id,disabled_at FROM twiggy.users"))
    return { rows: [{ id: args?.[0], disabled_at: null }] };
  if (
    ["BEGIN", "COMMIT", "ROLLBACK"].includes(sql) ||
    sql.startsWith("INSERT INTO twiggy.users") ||
    sql.startsWith("INSERT INTO twiggy.carts")
  ) return { rows: [] };
  throw new Error("Voice request attempted an unexpected database operation");
});
const client = Object.assign(new EventEmitter(), { query: authQueries, release() {} });
const pool = {
  connect: async () => client,
  query: async (_sql: string, args: unknown[]) => {
    if (args[1] !== "eval") throw new Error("Unexpected token lookup");
    return { rows: [{ id: randomUUID(), user_id: randomUUID(), expires_at: new Date(Date.now() + 60_000) }] };
  },
} as unknown as Pool;

function credential(id = randomUUID(), seconds = 600, verified = true) {
  const payload = Buffer.from(JSON.stringify({
    ...claims, sub: id, exp: Math.floor(Date.now() / 1000) + seconds,
  })).toString("base64url");
  const token = `eyJhbGciOiJmaXh0dXJlIn0.${payload}.${randomUUID()}`;
  if (verified) registered.set(token, id);
  return `Bearer ${token}`;
}

function recording(bytes = voiceFormat.headerBytes + 32_000): Uint8Array<ArrayBuffer> {
  const wav = new Uint8Array(bytes);
  wav.set(voiceWavHeader(bytes - voiceFormat.headerBytes));
  return wav;
}

let server: Server;
let base: string;
let auth: string;
const path = `/api${voiceFormat.path}`;
const transcript = "मुझे one masala dosa चाहिए";
beforeEach(async () => {
  provider.mockReset().mockImplementation(async () => Response.json({ text: transcript }));
  authQueries.mockClear();
  registered.clear();
  server = createApp(pool, {
    verify,
    allowedOrigins: [origin],
    transcribeVoice: groqTranscriber(key, provider),
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  auth = credential();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function upload({
  headers = {}, body = recording(), url = path, signal,
}: { headers?: Record<string, string>; body?: BodyInit; url?: string; signal?: AbortSignal } = {}) {
  return fetch(base + url, {
    method: "POST",
    headers: { Authorization: auth, Origin: origin, "Content-Type": voiceFormat.contentType, ...headers },
    body,
    signal: signal ?? null,
  });
}

async function wireUpload(headers: OutgoingHttpHeaders, chunks = [recording()]) {
  const request = httpRequest(base + path, {
    method: "POST",
    headers: { Authorization: auth, Origin: origin, "Content-Type": voiceFormat.contentType, ...headers },
  });
  const response = once(request, "response");
  for (const chunk of chunks) request.write(chunk);
  request.end();
  const [result] = await response;
  result.resume();
  return result.statusCode;
}

describe("voice endpoint security", () => {
  it("requires a registered authenticated browser credential", async () => {
    expect((await upload({ headers: { Authorization: "" } })).status).toBe(401);
    expect((await upload({ headers: { Authorization: credential(randomUUID(), -10) } })).status).toBe(401);
    expect((await upload({ headers: { Authorization: credential(randomUUID(), 600, false) } })).status).toBe(401);
    expect((await upload({ headers: { Authorization: `${auth}, ${auth}` } })).status).toBe(401);
    expect(await wireUpload({ Authorization: [auth, auth] })).toBe(401);
    expect((await upload({ headers: { Authorization: `Bearer twig_eval_${"a".repeat(43)}` } })).status).toBe(403);
    expect(provider).not.toHaveBeenCalled();
  });

  it("enforces the shared Host allowlist and requires an allowed Origin", async () => {
    for (const headers of [{ Origin: "" }, { Origin: "null" }, { Origin: "https://foreign.example" }]) {
      const response = await upload({ headers });
      expect(response.status).toBe(403);
      expect(response.headers.has("access-control-allow-origin")).toBe(false);
    }
    expect(await wireUpload({ Host: "foreign.example" })).toBe(403);
    expect(await wireUpload({ Origin: [origin, origin] })).toBe(403);
    expect(authQueries).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  it("only sends bounded audio to the fixed transcription endpoint and returns no metadata", async () => {
    const wav = recording(voiceFormat.maxBytes);
    wav[44] = 0x7f;
    provider.mockResolvedValueOnce(Response.json({ text: ` ${transcript} `, usage: { secret: key } }));
    const response = await upload({ body: wav, headers: { Origin: base } });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBe(base);
    expect(await response.json()).toEqual({ text: transcript });
    expect(provider).toHaveBeenCalledTimes(1);
    const call = provider.mock.calls[0];
    expect(call?.[0]).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(call?.[1]).toMatchObject({ method: "POST", redirect: "error" });
    expect(new Headers(call?.[1]?.headers).get("Authorization")).toBe(`Bearer ${key}`);
    const body = call?.[1]?.body as FormData;
    expect(body.get("model")).toBe("whisper-large-v3-turbo");
    expect(body.get("response_format")).toBe("json");
    expect(body.has("language")).toBe(false);
    expect(body.has("url")).toBe(false);
    const file = body.get("file") as File;
    expect(file.name).toBe("recording.wav");
    expect(file.type).toBe("audio/wav");
    expect(Buffer.from(await file.arrayBuffer()).equals(wav)).toBe(true);
    expect(authQueries).toHaveBeenCalledTimes(5);
  });

  it("rejects oversized, mislabeled, encoded, spoofed and empty audio before Groq", async () => {
    const spoofedDuration = recording();
    new DataView(spoofedDuration.buffer).setUint32(24, 8000, true);
    const spoofedLength = recording();
    new DataView(spoofedLength.buffer).setUint32(40, 2, true);
    expect((await upload({ body: recording(voiceFormat.maxBytes + 2) })).status).toBe(413);
    expect((await upload({ body: spoofedDuration })).status).toBe(400);
    expect((await upload({ body: spoofedLength })).status).toBe(400);
    expect((await upload({ body: recording(44) })).status).toBe(400);
    expect((await upload({ body: "<svg>spoofed</svg>" })).status).toBe(400);
    expect((await upload({ headers: { "Content-Encoding": "gzip" } })).status).toBe(415);
    expect((await upload({ headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(415);
    expect((await upload({ url: `${path}?userId=other` })).status).toBe(400);
    expect((await upload({ url: "/api/cart/items" })).status).toBe(415);
    expect(provider).not.toHaveBeenCalled();
  });

  it("caps chunked uploads without Content-Length", async () => {
    expect(await wireUpload({}, [recording(voiceFormat.maxBytes), new Uint8Array(2)])).toBe(413);
    expect(provider).not.toHaveBeenCalled();
  });

  it("limits by account across credential refreshes and caps combined request volume", async () => {
    const userId = randomUUID();
    for (let i = 0; i < 3; i++) {
      expect((await upload({ headers: { Authorization: credential(userId, 600 + i) } })).status).toBe(200);
    }
    const rejected = await upload({ headers: { Authorization: credential(userId) } });
    expect(rejected.status).toBe(429);
    expect(rejected.headers.get("retry-after")).toBeTruthy();
    for (let i = 0; i < 5; i++) {
      expect((await upload({ headers: { Authorization: credential() } })).status).toBe(200);
    }
    expect((await upload({ headers: { Authorization: credential() } })).status).toBe(429);
    expect(provider).toHaveBeenCalledTimes(8);
  });

  it("caps rolling daily usage across successive minute windows", async () => {
    const userId = randomUUID();
    const now = vi.spyOn(Date, "now");
    const start = now();
    for (let i = 0; i < 80; i++) {
      now.mockReturnValue(start + i * 61_000);
      expect((await upload({ headers: { Authorization: credential(i < 20 ? userId : undefined) } })).status).toBe(200);
      if (i === 19)
        expect((await upload({ headers: { Authorization: credential(userId) } })).status).toBe(429);
    }
    now.mockReturnValue(start + 80 * 61_000);
    expect((await upload({ headers: { Authorization: credential() } })).status).toBe(429);
    expect(provider).toHaveBeenCalledTimes(80);
  });

  it.each([[429, 429], [401, 503], [500, 503]])(
    "sanitizes upstream %s to %s",
    async (upstream, expected) => {
      provider.mockResolvedValueOnce(new Response(`Internal provider detail: ${key}`, { status: upstream }));
      const response = await upload();
      expect(response.status).toBe(expected);
      expect(await response.text()).not.toContain(key);
      expect(provider).toHaveBeenCalledTimes(1);
    },
  );

  it("rejects invalid provider responses and reports empty transcripts", async () => {
    provider.mockResolvedValueOnce(Response.json({ text: "   " }));
    const empty = await upload();
    expect(empty.status).toBe(422);
    expect(await empty.json()).toMatchObject({ error: { code: "NO_SPEECH" } });
    provider.mockResolvedValueOnce(Response.json({ text: { secret: key } }));
    expect((await upload()).status).toBe(503);
  });

  it("limits concurrent requests and aborts upstream work on disconnect", async () => {
    const pending = new AbortController();
    provider.mockImplementation((_input, options) => new Promise((_resolve, reject) => {
      const signal = options?.signal;
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const requests = Array.from({ length: 4 }, () =>
      upload({ headers: { Authorization: credential() }, signal: pending.signal }).catch((error: unknown) => error),
    );
    try {
      await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(4));
      expect((await upload()).status).toBe(429);
    } finally {
      pending.abort();
      await Promise.all(requests);
    }
    await vi.waitFor(() => expect(provider.mock.calls.every(([, options]) => options?.signal?.aborted)).toBe(true));
    provider.mockResolvedValueOnce(Response.json({ text: transcript }));
    expect((await upload()).status).toBe(200);
  });
});
