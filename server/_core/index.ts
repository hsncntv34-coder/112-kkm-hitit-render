import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { radioRouter } from "./radio";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.use("/api/radio", radioRouter);
  const transcriptionWindows = new Map<string, { startedAt: number; count: number }>();
  app.post("/api/transcribe", express.raw({ type: () => true, limit: "20mb" }), async (req, res) => {
    const contentType = String(req.headers["content-type"] || "").split(";")[0].toLowerCase();
    if (!["audio/webm", "audio/ogg", "audio/mp4", "audio/wav", "audio/mpeg"].includes(contentType)) {
      res.status(415).json({ error: "Desteklenmeyen ses biçimi." }); return;
    }
    const ip = req.ip || "unknown";
    const now = Date.now();
    const bucket = transcriptionWindows.get(ip);
    if (bucket && now - bucket.startedAt < 60_000 && bucket.count >= 8) {
      res.status(429).json({ error: "Çok sık kayıt gönderildi. Bir dakika sonra yeniden deneyin." }); return;
    }
    if (!bucket || now - bucket.startedAt >= 60_000) transcriptionWindows.set(ip, { startedAt: now, count: 1 });
    else bucket.count += 1;
    const audio = req.body as Buffer;
    if (!Buffer.isBuffer(audio) || audio.length < 256) { res.status(400).json({ error: "Ses kaydı boş veya çok kısa." }); return; }
    const base = process.env.MANUS_API_URL;
    const key = process.env.MANUS_API_KEY;
    if (!base || !key) { res.status(503).json({ error: "Transkripsiyon servisi kullanılamıyor." }); return; }
    try {
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type: contentType }), `announcement.${contentType.split("/")[1]}`);
      form.append("model", "whisper-1");
      form.append("prompt", "Türkçe bir 112 eğitim telsiz anonsunu kelimesi kelimesine yazıya çevir. Tıbbi kısaltmalar: GKS, EKG, TA, SPO2.");
      const response = await fetch(`${base.replace(/\/$/, "")}/v1/audio/transcriptions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) {
        console.error("[Transcription] Upstream status:", response.status);
        res.status(response.status === 429 ? 429 : 502).json({ error: response.status === 429 ? "Ses hizmeti şu anda yoğun. Biraz sonra yeniden deneyin." : "Ses yazıya çevrilemedi. Lütfen yeniden deneyin." });
        return;
      }
      const result = await response.json() as { text?: string };
      if (!result.text?.trim()) { res.status(502).json({ error: "Konuşma algılanmadı. Daha net ve biraz daha uzun konuşmayı deneyin." }); return; }
      res.set("Cache-Control", "no-store").json({ text: result.text.trim() });
    } catch (error) {
      console.error("[Transcription] Request failed:", error instanceof Error ? error.name : "unknown");
      res.status(502).json({ error: "Ses hizmetine erişilemedi. İnternet bağlantısını kontrol edip tekrar deneyin." });
    }
  });
  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });
  registerOAuthRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  server.on("error", error => { console.error("Server failed:", error.message); process.exit(1); });
  server.listen(port, "0.0.0.0", () => console.log(`Server listening on port ${port}`));
}

startServer().catch(error => { console.error(error); process.exit(1); });
