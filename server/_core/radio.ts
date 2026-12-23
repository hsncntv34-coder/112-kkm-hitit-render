import { randomUUID } from "node:crypto";
import { AccessToken } from "livekit-server-sdk";
import { jwtVerify } from "jose";
import { Router, type Request } from "express";

const ROOM = "112-public";
const LEASE_MS = 15_000;
const TOKEN_TTL_SECONDS = 60 * 60;
const router = Router();

type WindowBucket = { startedAt: number; count: number };
type FloorLease = { identity: string; expiresAt: number };
const limits = new Map<string, WindowBucket>();
const leases = new Map<string, FloorLease>();

function limited(req: Request, key: string, max: number): boolean {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const id = `${key}:${ip}`;
  const bucket = limits.get(id);
  if (!bucket || now - bucket.startedAt >= 60_000) {
    limits.set(id, { startedAt: now, count: 1 });
    return false;
  }
  if (bucket.count >= max) return true;
  bucket.count += 1;
  return false;
}

function credentials() {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret) return undefined;
  return { apiKey, apiSecret };
}

function rateLimit(req: Request, res: Parameters<NonNullable<Parameters<typeof router.post>[1]>>[1], key: string, max: number): boolean {
  if (!limited(req, key, max)) return false;
  res.status(429).json({ error: "Çok sık istek gönderildi. Lütfen biraz sonra yeniden deneyin." });
  return true;
}

router.get("/config", (_req, res) => {
  const { SUPABASE_URL, SUPABASE_ANON_KEY, LIVEKIT_URL } = process.env;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !LIVEKIT_URL) {
    res.status(503).json({ error: "Radyo yapılandırması şu anda kullanılamıyor." });
    return;
  }
  res.set("Cache-Control", "no-store").json({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, livekitUrl: LIVEKIT_URL });
});

router.post("/token", async (req, res) => {
  if (rateLimit(req, res, "radio-token", 10)) return;
  const displayName = req.body?.name;
  if (typeof displayName !== "string" || displayName.trim().length < 1 || displayName.trim().length > 32 || /[\u0000-\u001f\u007f]/.test(displayName)) {
    res.status(400).json({ error: "Görünen ad 1–32 karakter olmalıdır." });
    return;
  }
  const config = credentials();
  const url = process.env.LIVEKIT_URL;
  if (!config || !url) {
    res.status(503).json({ error: "Canlı radyo servisi şu anda kullanılamıyor." });
    return;
  }
  const identity = randomUUID();
  try {
    const token = new AccessToken(config.apiKey, config.apiSecret, {
      identity,
      name: displayName.trim(),
      ttl: TOKEN_TTL_SECONDS,
    });
    token.addGrant({ roomJoin: true, room: ROOM, canSubscribe: true, canPublish: true, canPublishData: true });
    res.set("Cache-Control", "no-store").json({ url, token: await token.toJwt(), identity });
  } catch {
    res.status(503).json({ error: "Canlı radyo erişim anahtarı oluşturulamadı." });
  }
});

async function verifiedIdentity(req: Request): Promise<string | undefined> {
  const auth = req.header("authorization");
  const match = auth?.match(/^Bearer\s+(.+)$/i);
  const config = credentials();
  if (!match || !config) return undefined;
  try {
    const secret = new TextEncoder().encode(config.apiSecret);
    const { payload } = await jwtVerify(match[1], secret, { issuer: config.apiKey, algorithms: ["HS256"] });
    const video = payload.video as Record<string, unknown> | undefined;
    if (typeof payload.sub !== "string" || !payload.sub || video?.room !== ROOM || video.roomJoin !== true) return undefined;
    return payload.sub;
  } catch {
    return undefined;
  }
}

router.post("/floor/claim", async (req, res) => {
  if (rateLimit(req, res, "radio-floor", 30)) return;
  const identity = await verifiedIdentity(req);
  if (!identity) {
    res.status(401).json({ error: "Geçerli radyo erişim anahtarı gereklidir." });
    return;
  }
  const now = Date.now();
  const current = leases.get(ROOM);
  if (current && current.expiresAt > now && current.identity !== identity) {
    res.status(409).json({ error: "Yayın sırası şu anda başka bir katılımcıda.", expiresAt: current.expiresAt });
    return;
  }
  const expiresAt = now + LEASE_MS;
  leases.set(ROOM, { identity, expiresAt });
  res.set("Cache-Control", "no-store").json({ room: ROOM, identity, expiresAt, leaseMs: LEASE_MS });
});

router.post("/floor/release", async (req, res) => {
  if (rateLimit(req, res, "radio-floor", 30)) return;
  const identity = await verifiedIdentity(req);
  if (!identity) {
    res.status(401).json({ error: "Geçerli radyo erişim anahtarı gereklidir." });
    return;
  }
  const current = leases.get(ROOM);
  if (current && current.expiresAt > Date.now() && current.identity !== identity) {
    res.status(409).json({ error: "Yayın izni bu katılımcıya ait değil." });
    return;
  }
  if (current?.identity === identity) leases.delete(ROOM);
  res.json({ released: true });
});

export const radioRouter = router;
