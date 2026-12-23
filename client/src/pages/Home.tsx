import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Ambulance, AudioLines, BellRing, Check, ChevronDown, Clipboard, Clock3, Hospital, Mic, MicOff, Radio, RotateCcw, Send, Share2, ShieldAlert, Siren, Users, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Room, RoomEvent, Track, createLocalAudioTrack, type LocalAudioTrack } from "livekit-client";
import { appendAnnouncementTranscript, collectSpeechResult, hasAgeAndSex, isAndroidChrome, type SpeechResultsEventLike } from "@/lib/speech-recognition";

type Case = { id: string; title: string; badge: string; transcript: string };
type Log = { id: number; time: string; sender: string; text: string; kind?: string };
type TeamMember = { role: string; name: string };
const seedCases: Case[] = [
  { id: "acs", title: "Vaka #1: Akut Koroner Sendrom / Göğüs Ağrısı", badge: "58 Yaş Erkek • TA: 90/60", transcript: "58 yaş erkek hasta, göğüs ağrısı mevcut, tansiyon 90/60, nakil onayı talep ediyoruz." },
  { id: "stroke", title: "Vaka #2: İskemik İnme / SVO", badge: "72 Yaş Kadın • TA: 165/95", transcript: "72 yaş kadın hasta, ani gelişen konuşma bozukluğu ve sağ taraf güçsüzlüğü mevcut. Semptom başlangıcı 40 dakika önce." },
  { id: "anaphylaxis", title: "Vaka #3: Anafilaktik Şok", badge: "34 Yaş Erkek • TA: 80/50", transcript: "34 yaş erkek hasta, arı sokması sonrası yaygın ürtiker ve nefes darlığı mevcut, tansiyon 80/50." },
];
const defaultTeam: TeamMember[] = [
  { role: "Ekip Lideri & KKM", name: "Öğrenci 1" }, { role: "Telsiz Operatörü", name: "Öğrenci 2" }, { role: "Havayolu / Solunum", name: "Öğrenci 3" }, { role: "Dolaşım / EKG", name: "Öğrenci 4" }, { role: "İlaç / Kayıt", name: "Öğrenci 5" },
];
const hospitals = ["Hitit Üni. Erol Olçok EAH", "İskilip Atıf Hoca DH", "Sungurlu DH", "Osmancık DH", "Çorum Özel Hastanesi"];
const STORAGE = "112kkm-state-v1";
function loadState() { try { return JSON.parse(localStorage.getItem(STORAGE) || "{}"); } catch { return {}; } }
function mmss(seconds: number) { return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`; }
function timeNow(seconds: number) { return mmss(seconds); }
function uid() { return Date.now() + Math.floor(Math.random() * 1000); }
function latestLogVersion(logs: Log[] = []) { return logs.reduce((latest, entry) => Math.max(latest, Number(entry.id) || 0), 0); }
function mergeLogs(current: Log[], incoming: Log[]) {
  const entries = new Map<number, Log>();
  for (const entry of [...current, ...incoming]) entries.set(Number(entry.id), entry);
  return [...entries.values()].sort((a, b) => b.id - a.id).slice(0, 100);
}

export default function Home() {
  const saved = useMemo(loadState, []);
  const androidChromeNoSpeech = typeof navigator !== "undefined" && isAndroidChrome(navigator.userAgent);
  const [cases, setCases] = useState<Case[]>(saved.cases || seedCases);
  const [activeCase, setActiveCase] = useState<Case>(saved.activeCase || seedCases[0]);
  const [team, setTeam] = useState<TeamMember[]>(saved.team || defaultTeam);
  const [teamDraft, setTeamDraft] = useState<TeamMember[]>(saved.team || defaultTeam);
  const [transcript, setTranscript] = useState(saved.transcript || seedCases[0].transcript);
  const [logs, setLogs] = useState<Log[]>(saved.logs || [{ id: 1, time: "00:25", sender: "Saha Ekibi", text: seedCases[0].transcript }]);
  const [contentVersion, setContentVersion] = useState<number>(Math.max(Number(saved.contentVersion) || 0, latestLogVersion(saved.logs || [])));
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [browserSpeechSupported, setBrowserSpeechSupported] = useState(false);
  const [manual, setManual] = useState("");
  const [hospital, setHospital] = useState("");
  const [kkmAction, setKkmAction] = useState("GKS Bilgisini Sor");
  const [logo, setLogo] = useState<string | null>("/hitit-logo.jpg");
  const [modal, setModal] = useState<"team" | "case" | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newBadge, setNewBadge] = useState("");
  const [warning, setWarning] = useState("");
  const [radioStatus, setRadioStatus] = useState("Bağlanıyor…");
  const [radioError, setRadioError] = useState("");
  const [onlineCount, setOnlineCount] = useState(0);
  const [speakers, setSpeakers] = useState<string[]>([]);
  const [listenReady, setListenReady] = useState(false);
  const livekitRef = useRef<Room | null>(null);
  const liveTrackRef = useRef<LocalAudioTrack | null>(null);
  const supabaseRef = useRef<SupabaseClient | null>(null);
  const realtimeRef = useRef<ReturnType<SupabaseClient["channel"]> | null>(null);
  const originRef = useRef(crypto.randomUUID());
  const applyingRemoteRef = useRef(false);
  const leaseTimerRef = useRef<number | null>(null);
  const leaseRef = useRef(false);
  const floorTokenRef = useRef("");
  const snapshotRef = useRef<any>({});
  const contentVersionRef = useRef(contentVersion);
  const liveSpeakingRef = useRef(false);
  const [identity] = useState(() => `Misafir-${Math.random().toString(36).slice(2, 7)}`);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const speechRecognitionRef = useRef<any>(null);
  const speechTranscriptRef = useRef("");
  const speechErrorRef = useRef("");
  const speechRecognitionStoppingRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const incomingSyncRef = useRef(false);
  const ageOk = hasAgeAndSex(transcript);
  const vitalsOk = /(TA|tansiyon|nabız|saturasyon|spo2|solunum)/i.test(transcript) && /\d{2,3}/.test(transcript);
  const gksOk = /GKS\s*[:=]?\s*\d{1,2}/i.test(transcript);
  const ecgOk = /(EKG|ritmi|sinüs|sinus|ST elevasyonu|fibrilasyon)/i.test(transcript);
  const danger = /(nitrat|nitrogliserin)/i.test(transcript) && /(90\/60|80\/50|hipotans|düşük tansiyon)/i.test(transcript);
  const checks = [ageOk, vitalsOk, gksOk, ecgOk];
  const score = useMemo(() => Math.max(0, Math.min(100, 25 * checks.filter(Boolean).length + (logs.length > 1 ? 5 : 0))), [ageOk, vitalsOk, gksOk, ecgOk, logs.length]);

  useEffect(() => { const t = window.setInterval(() => { if (running) setSeconds(s => s + 1); }, 1000); return () => clearInterval(t); }, [running]);
  useEffect(() => { const w = window as any; setBrowserSpeechSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition)); }, []);
  useEffect(() => { snapshotRef.current = { cases, activeCase, team, transcript, logs, logo, contentVersion, running, seconds }; }, [cases, activeCase, team, transcript, logs, logo, contentVersion, running, seconds]);
  useEffect(() => {
    if (incomingSyncRef.current) { incomingSyncRef.current = false; return; }
    const payload = { cases, activeCase, team, transcript, logs, logo, contentVersion };
    try { localStorage.setItem(STORAGE, JSON.stringify(payload)); } catch { toast.error("Yerel kayıt alanı dolu; logo boyutunu küçültmeyi deneyin."); }
    channelRef.current?.postMessage(payload);
    if (!applyingRemoteRef.current) realtimeRef.current?.send({ type: "broadcast", event: "sync", payload: { type: "state", origin: originRef.current, state: payload } });
  }, [cases, activeCase, team, transcript, logs, logo, contentVersion]);
  useEffect(() => {
    const payload = { type: "timer", origin: originRef.current, running, seconds };
    channelRef.current?.postMessage(payload);
    if (!applyingRemoteRef.current) realtimeRef.current?.send({ type: "broadcast", event: "sync", payload });
  }, [running, seconds]);
  useEffect(() => {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel("112kkm-room"); channelRef.current = ch;
      ch.onmessage = (e) => { const d = e.data; if (d?.type === "timer") { if (typeof d.running === "boolean") setRunning(d.running); if (typeof d.seconds === "number") setSeconds(d.seconds); return; } if (d?.transcript) { incomingSyncRef.current = true; const incomingVersion = Number(d.contentVersion) || latestLogVersion(d.logs || []); if (incomingVersion > contentVersionRef.current || (incomingVersion === 0 && contentVersionRef.current === 0)) { contentVersionRef.current = incomingVersion; setContentVersion(incomingVersion); setTranscript(d.transcript); setActiveCase(d.activeCase || seedCases[0]); } setLogs(prev => mergeLogs(prev, d.logs || [])); } };
      return () => ch.close();
    }
  }, []);
  useEffect(() => {
    let disposed = false;
    let channel: ReturnType<SupabaseClient["channel"]> | null = null;
    let room: Room | null = null;
    const attachRemote = (track: any, publication: any, participant: any) => {
      if (track.kind !== Track.Kind.Audio) return;
      const element = track.attach(); element.autoplay = true; element.setAttribute("playsinline", "true");
      element.play().catch(() => setListenReady(false));
      element.dataset.radioIdentity = participant.identity;
      document.body.appendChild(element);
    };
    const detachRemote = (track: any) => track.detach().forEach((element: HTMLMediaElement) => element.remove());
    const applyState = (state: any) => {
      applyingRemoteRef.current = true; incomingSyncRef.current = true;
      if (state.cases) setCases(state.cases); if (state.activeCase) setActiveCase(state.activeCase); if (state.team) setTeam(state.team);
      const incomingLogs = Array.isArray(state.logs) ? state.logs : [];
      const incomingVersion = Number(state.contentVersion) || latestLogVersion(incomingLogs);
      if (incomingVersion > contentVersionRef.current || (incomingVersion === 0 && contentVersionRef.current === 0)) {
        contentVersionRef.current = incomingVersion; setContentVersion(incomingVersion);
        if (typeof state.transcript === "string") setTranscript(state.transcript);
      }
      if (incomingLogs.length) setLogs(prev => mergeLogs(prev, incomingLogs)); if (state.logo) setLogo(state.logo);
      if (typeof state.running === "boolean") setRunning(state.running); if (typeof state.seconds === "number") setSeconds(state.seconds);
      window.setTimeout(() => { applyingRemoteRef.current = false; incomingSyncRef.current = false; }, 0);
    };
    const setup = async () => {
      try {
        const configResponse = await fetch("/api/radio/config");
        if (!configResponse.ok) throw new Error("Telsiz ayarları alınamadı.");
        const config = await configResponse.json();
        if (!config.supabaseUrl || !config.supabaseAnonKey || !config.livekitUrl) throw new Error("Ortak telsiz henüz yapılandırılmamış.");
        if (disposed) return;
        const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey); supabaseRef.current = supabase;
        channel = supabase.channel("112-open-radio", { config: { broadcast: { self: false } } }); realtimeRef.current = channel;
        channel.on("broadcast", { event: "sync" }, ({ payload }: any) => {
          if (!payload || payload.origin === originRef.current) return;
          if (payload.type === "timer") { if (typeof payload.running === "boolean") setRunning(payload.running); if (typeof payload.seconds === "number") setSeconds(payload.seconds); return; }
          if (payload.type === "state") applyState(payload.state || {});
          if (payload.type === "snapshot-request") channel?.send({ type: "broadcast", event: "sync", payload: { type: "snapshot", origin: originRef.current, target: payload.origin, state: snapshotRef.current } });
          if (payload.type === "snapshot" && payload.target === originRef.current) applyState(payload.state || {});
        });
        channel.subscribe((status: string) => { if (status === "SUBSCRIBED") channel?.send({ type: "broadcast", event: "sync", payload: { type: "snapshot-request", origin: originRef.current } }); });
        const tokenResponse = await fetch("/api/radio/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: identity }) });
        if (!tokenResponse.ok) throw new Error("Telsiz bağlantı anahtarı alınamadı.");
        const credentials = await tokenResponse.json();
        if (!credentials.url || !credentials.token) throw new Error("Telsiz bağlantı bilgisi eksik.");
        room = new Room(); livekitRef.current = room;
        room.on(RoomEvent.TrackSubscribed, attachRemote).on(RoomEvent.TrackUnsubscribed, detachRemote)
          .on(RoomEvent.ParticipantConnected, () => setOnlineCount(room?.remoteParticipants.size ?? 0))
          .on(RoomEvent.ParticipantDisconnected, () => setOnlineCount(room?.remoteParticipants.size ?? 0))
          .on(RoomEvent.ActiveSpeakersChanged, (active: any[]) => setSpeakers(active.map(p => p.identity)));
        room.on(RoomEvent.Connected, () => { setRadioStatus("Bağlı"); setOnlineCount((room?.remoteParticipants.size ?? 0) + 1); });
        room.on(RoomEvent.Disconnected, () => { setRadioStatus("Bağlantı kesildi"); setOnlineCount(0); });
        await room.connect(credentials.url, credentials.token);
        for (const participant of room.remoteParticipants.values()) for (const publication of participant.trackPublications.values()) if (publication.track) attachRemote(publication.track, publication, participant);
      } catch (error) {
        if (!disposed) { setRadioStatus("Çevrimdışı"); setRadioError(error instanceof Error ? error.message : "Ortak telsize bağlanılamadı."); }
      }
    };
    void setup();
    return () => { disposed = true; if (leaseTimerRef.current) clearInterval(leaseTimerRef.current); speechRecognitionStoppingRef.current = true; try { speechRecognitionRef.current?.abort(); } catch { /* recognition may already be stopped */ } speechRecognitionRef.current = null; void releaseLease();
      const track = liveTrackRef.current; if (track) { void room?.localParticipant.unpublishTrack(track); track.stop(); liveTrackRef.current = null; } if (room) void room.disconnect(); if (channel) void channel.unsubscribe(); };
  }, []);
  async function releaseLease() {
    if (leaseTimerRef.current) { clearInterval(leaseTimerRef.current); leaseTimerRef.current = null; }
    if (leaseRef.current) { leaseRef.current = false; try { await fetch("/api/radio/floor/release", { method: "POST", headers: { Authorization: `Bearer ${floorTokenRef.current}` } }); } catch { /* lease expires server-side */ } }
    liveSpeakingRef.current = false;
    const track = liveTrackRef.current; liveTrackRef.current = null;
    if (track) { try { await livekitRef.current?.localParticipant.unpublishTrack(track); } catch { /* room may already be disconnected */ } track.stop(); }
    floorTokenRef.current = "";
  }
  async function enableListening() {
    try { await livekitRef.current?.startAudio(); setListenReady(true); }
    catch { setListenReady(false); toast.error("Ses açılamadı. Sayfaya dokunduktan sonra tekrar deneyin veya tarayıcı ses iznini kontrol edin."); }
  }
  async function claimFloor() {
    const tokenResponse = await fetch("/api/radio/token", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: identity }) });
    if (!tokenResponse.ok) throw new Error("Telsiz tokenı alınamadı."); const { token } = await tokenResponse.json();
    const response = await fetch("/api/radio/floor/claim", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ identity }) });
    if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || "Kanal başka bir katılımcıda; biraz sonra tekrar deneyin."); }
    leaseRef.current = true; floorTokenRef.current = token;
    leaseTimerRef.current = window.setInterval(async () => { try { const renewed = await fetch("/api/radio/floor/claim", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ identity, renew: true }) }); if (!renewed.ok) { await stopPTT(); toast.error("Yayın izni sona erdi."); } } catch { await stopPTT(); } }, 5000);
    return token;
  }
  useEffect(() => { setWarning(danger ? "Hipotansif hastada dilaltı nitrat uygulaması kontrendikedir. Bu uyarı eğitim simülasyonu içindir." : ""); }, [danger]);

  function beep() { if (muted) return; try { const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain(); osc.type = "sine"; osc.frequency.value = 880; gain.gain.value = 0.08; osc.connect(gain); gain.connect(ctx.destination); osc.start(); window.setTimeout(() => { osc.stop(); void ctx.close(); }, 140); } catch { /* browser audio unavailable */ } }
  function addLog(sender: string, text: string, kind?: string) { const entry = { id: uid(), time: timeNow(seconds), sender, text, kind }; contentVersionRef.current = entry.id; setContentVersion(entry.id); setLogs(prev => [entry, ...prev].slice(0, 100)); return entry; }
  function submitAnnouncement(text = manual, sender = "Saha Ekibi") { const value = text.trim(); if (!value) { toast.error("Önce anons metni girin."); return; } beep(); setTranscript((previous: string) => appendAnnouncementTranscript(previous, value)); addLog(sender, value); setManual(""); setWarning(/nitrat/i.test(value) && /(90\/60|80\/50|hipotans)/i.test(value) ? "Hipotansif hastada dilaltı nitrat uygulaması kontrendikedir. Eğitim simülasyonu uyarısı." : ""); }
  async function startPTT() {
    const w = window as any;
    const SpeechRecognition = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!navigator.mediaDevices?.getUserMedia || (!SpeechRecognition && typeof MediaRecorder === "undefined")) { toast.error("Bu tarayıcı mikrofon kaydını desteklemiyor. Lütfen güncel Safari veya Chrome kullanın."); return; }
    try {
      await claimFloor();
      const liveTrack = await createLocalAudioTrack(); liveTrackRef.current = liveTrack;
      await livekitRef.current?.localParticipant.publishTrack(liveTrack);
      liveSpeakingRef.current = true;
      if (androidChromeNoSpeech) {
        setManual(""); setSpeaking(true); beep(); return;
      }
      if (SpeechRecognition) {
        try {
          const recognition = new SpeechRecognition();
          speechTranscriptRef.current = ""; speechErrorRef.current = ""; speechRecognitionStoppingRef.current = false;
          recognition.lang = "tr-TR"; recognition.continuous = true; recognition.interimResults = true; recognition.maxAlternatives = 1;
          recognition.onresult = (event: SpeechResultsEventLike) => {
            const collected = collectSpeechResult(event, speechTranscriptRef.current);
            speechTranscriptRef.current = collected.finalTranscript;
            setManual(collected.displayText);
          };
          recognition.onerror = (event: any) => {
            const error = String(event.error || "tanıma hatası");
            if (error === "aborted" && speechRecognitionStoppingRef.current) return;
            speechErrorRef.current = error;
          };
          recognition.onend = () => {
            if (speechRecognitionStoppingRef.current || speechRecognitionRef.current !== recognition || !liveSpeakingRef.current || (speechErrorRef.current && speechErrorRef.current !== "no-speech")) return;
            window.setTimeout(() => { if (!speechRecognitionStoppingRef.current && speechRecognitionRef.current === recognition && liveSpeakingRef.current) { try { recognition.start(); } catch { speechErrorRef.current = "oturum yeniden başlatılamadı"; } } }, 250);
          };
          speechRecognitionRef.current = recognition;
          setManual("");
          try { recognition.start(liveTrack.mediaStreamTrack); }
          catch { recognition.start(); }
          setSpeaking(true); beep(); return;
        } catch {
          try { speechRecognitionRef.current?.abort(); } catch { /* start did not complete */ }
          speechRecognitionRef.current = null;
        }
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        const audio = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        recorderRef.current = null;
        if (audio.size < 256) { setSpeaking(false); toast.error("Ses kaydı çok kısa. Biraz daha uzun konuşup tekrar deneyin."); return; }
        if (audio.size > 20 * 1024 * 1024) { setSpeaking(false); toast.error("Kayıt çok uzun; lütfen daha kısa anons yapın."); return; }
        setTranscribing(true);
        try {
          const response = await fetch("/api/transcribe", { method: "POST", headers: { "Content-Type": audio.type || "audio/webm" }, body: audio });
          const data = await response.json().catch(() => ({ error: response.status === 413 ? "Kayıt çok büyük; daha kısa konuşmayı deneyin." : "Ses yazıya çevrilemedi. Lütfen tekrar deneyin." }));
          if (!response.ok) throw new Error(data.error || "Ses yazıya çevrilemedi.");
          submitAnnouncement(String(data.text || ""));
        } catch (error) { toast.error(error instanceof Error ? error.message : "Ses yazıya çevrilemedi."); }
        finally { setTranscribing(false); setSpeaking(false); }
      };
      recorder.start(250);
      recorderRef.current = recorder;
      setSpeaking(true); setManual(""); beep();
    } catch (error) {
      await releaseLease();
      const name = error instanceof DOMException ? error.name : "";
      toast.error(name === "NotAllowedError" ? "Mikrofon izni verilmedi. Tarayıcı ayarlarından mikrofon iznini açın." : "Mikrofon açılamadı. Sayfayı yenileyip tekrar deneyin.");
      setSpeaking(false);
    }
  }
  async function stopPTT() {
    if (!speaking && !liveSpeakingRef.current) return;
    setSpeaking(false);
      const recognition = speechRecognitionRef.current;
    if (androidChromeNoSpeech && !recognition && !recorderRef.current) toast.info("Canlı ses gönderildi. Yazılı anonsu alttaki alana girip İlet'e basın; diğer katılımcılarda da görünür.");
    if (recognition) {
      speechRecognitionStoppingRef.current = true; setTranscribing(true);
      const result = await new Promise<string>(resolve => {
        let finished = false;
        let timeout = 0;
        const finish = () => { if (finished) return; finished = true; window.clearTimeout(timeout); resolve(speechTranscriptRef.current.trim()); };
        recognition.onend = finish;
        timeout = window.setTimeout(finish, 2000);
        try { recognition.stop(); } catch { finish(); }
      });
      speechRecognitionRef.current = null; speechRecognitionStoppingRef.current = false;
      if (result) submitAnnouncement(result);
      else toast.error(speechErrorRef.current === "aborted" ? "Tarayıcı konuşma tanımayı kesti. Mikrofonu başka bir uygulama kullanıyor olabilir; tekrar deneyin veya anonsu elle yazın." : speechErrorRef.current ? `Tarayıcı konuşma tanıma hatası: ${speechErrorRef.current}. İnterneti/mikrofon iznini kontrol edin veya manuel yazın.` : "Konuşma algılanmadı. Biraz daha net konuşup tekrar deneyin veya anonsu elle yazın.");
      setTranscribing(false);
    }
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    await releaseLease();
  }
  function togglePTT() { if (speaking) stopPTT(); else startPTT(); }
  function addSnippet(text: string) { setManual(prev => prev ? `${prev}, ${text}` : text); }
  function requestInfo(type: "gks" | "ecg") { const msg = type === "gks" ? "GKS skorunu ve bileşenlerini bildirir misiniz?" : "12 derivasyonlu EKG ritmini ve ST bulgularını iletir misiniz?"; setKkmAction(type === "gks" ? "GKS Bilgisini Sor" : "EKG Ritmini İste"); addLog("112 KKM", msg, "request"); beep(); window.setTimeout(() => { const reply = type === "gks" ? "GKS 15, bilinci açık, koopere ve oryante." : "EKG: sinüs ritmi, ST elevasyonu mevcut."; setTranscript((prev: string) => `${prev} ${reply}`); addLog("Saha Ekibi • Otomatik yanıt", reply, "reply"); }, 1100); }
  function sendKkm() { let msg = kkmAction; if (kkmAction.includes("Hedef Hastane")) { if (!hospital) { toast.error("Önce hedef hastane seçin."); return; } msg = `Hedef hastane: ${hospital}. Nakil koordinasyonu başlatıldı.`; } if (kkmAction.includes("İlaç")) msg = "KKM uyarısı: hipotansiyon durumunda nitrat uygulamayın; klinik bilgileri teyit edin. (Eğitim simülasyonu)"; addLog("112 KKM", msg); toast.success("Anons iletişim kaydına eklendi."); }
  function setCase(c: Case) { const entry = { id: uid(), time: timeNow(seconds), sender: "Saha Ekibi", text: c.transcript }; contentVersionRef.current = entry.id; setContentVersion(entry.id); setActiveCase(c); setTranscript(c.transcript); setLogs([entry]); setHospital(""); }
  function reset() { const entry = { id: uid(), time: "00:00", sender: "Saha Ekibi", text: activeCase.transcript }; contentVersionRef.current = entry.id; setContentVersion(entry.id); setRunning(false); setSeconds(0); setTranscript(activeCase.transcript); setLogs([entry]); setManual(""); setHospital(""); toast.success("Simülasyon sıfırlandı."); }
  async function share() { try { await navigator.clipboard.writeText(window.location.href); toast.success("Uygulama bağlantısı panoya kopyalandı."); } catch { toast.error("Pano erişimi yok. Bağlantıyı adres çubuğundan kopyalayın."); } }
  function uploadLogo(e: React.ChangeEvent<HTMLInputElement>) { const file = e.target.files?.[0]; if (!file) return; if (!file.type.startsWith("image/")) { toast.error("Lütfen bir görsel seçin."); return; } const reader = new FileReader(); reader.onload = () => setLogo(String(reader.result)); reader.readAsDataURL(file); }
  function scoreSimulation() { const missing = [!ageOk && "yaş/cinsiyet", !vitalsOk && "vital bulgular", !gksOk && "GKS", !ecgOk && "EKG"].filter(Boolean); toast(score >= 75 ? `Başarılı koordinasyon • ${score}/100` : `Eksik bilgi: ${missing.join(", ") || "anons süreci"} • ${score}/100`); }

  const IconBadge = ({ icon: Icon }: { icon: any }) => <span className="icon-badge"><Icon size={17} /></span>;
  const statusRow = (label: string, ok: boolean) => <div className="status-row" key={label}><span>{label}: <b className={ok ? "ok" : "missing"}>{ok ? "Tamam" : "Eksik"}</b></span><span className={`status-icon ${ok ? "done" : "not-done"}`}>{ok ? <Check size={15} /> : <X size={14} />}</span></div>;

  return <div className="app-shell">
    <header className="topline"><div className="identity"><span className="live-dot"/><span>ACİL SAĞLIK HİZMETLERİ EĞİTİM MODÜLÜ</span></div><h1>112 Telsiz &amp; KKM Uygulaması</h1><span className="institution">HİTİT ÜNİVERSİTESİ</span></header>
    <section className="controlbar">
      <div className="logo-area"><div className="logo-box">{logo ? <img src={logo} alt="Hitit Üniversitesi" className="brand-logo" onError={() => setLogo(null)} /> : <><svg viewBox="0 0 100 100" className="fallback-mark" aria-label="Hitit Üniversitesi logosu"><rect width="100" height="100" rx="18" fill="#002855"/><path d="M18 82A64 64 0 0 1 82 18v64z" fill="#f97316"/><path d="M25 77Q38 42 75 28M34 78Q46 55 78 43M48 80Q57 66 80 57M25 60 48 78M38 43 68 77M57 29 80 61" stroke="white" strokeWidth="5" strokeLinecap="round"/></svg><div><b>HİTİT</b><small>ÜNİVERSİTESİ</small></div></>}</div></div>
      <button className="button button-light team-trigger" onClick={() => { setTeamDraft(team.map(member => ({ ...member }))); setModal("team"); }}><Users size={16}/><span>Ekip Çalışması: <b>5 Öğrenci</b></span><small>Düzenle</small></button>
      <div className="button-group"><button className="button button-primary" onClick={() => setRunning(v => !v)}>{running ? "Duraklat" : seconds ? "Devam Et" : "Başlat"}</button><button className="button button-quiet" onClick={reset}>Sıfırla</button></div>
      <div className="timer"><Clock3 size={17}/><span>Kronometre: <b>{mmss(seconds)}</b></span></div>
      <button className="button button-green" onClick={() => setModal("case")}><span>＋</span> Vaka Seç / Yeni Vaka</button><button className="button button-dark share" onClick={share}><Share2 size={15}/> Paylaş</button>
    </section>
    <section className="case-strip"><div className="case-name"><span className="case-label">AKTİF VAKA</span><b>{activeCase.title}</b><span className="vitals-pill">{activeCase.badge}</span></div><div className="team-strip">{team.map((m,i)=><span key={i}>{i+1}. {m.name}</span>)}</div></section>
    <section className="radio-status" aria-live="polite"><div><Radio size={16}/><b>Ortak 112 Telsiz</b><span className={radioStatus === "Bağlı" ? "radio-online" : ""}>{radioStatus}</span><span>{onlineCount} katılımcı çevrimiçi</span>{speakers.length > 0 && <span>Konuşan: {speakers.join(", ")}</span>}</div><button onClick={enableListening} disabled={listenReady}>{listenReady ? "Ses etkin" : "Telsiz sesini etkinleştir / dinle"}</button>{radioError && <small role="status">{radioError} — Metin simülasyonu kullanılabilir.</small>}</section>
    <main className="workspace">
      <section className="panel field-panel"><div className="panel-head"><span className="eyebrow">1. İSTASYON • AMBULANS EKİBİ</span><button className="sound-toggle" onClick={() => setMuted(v => !v)}>{muted ? <VolumeX size={15}/> : <Volume2 size={15}/>} {muted ? "Ses Kapalı" : "Ses Açık"}</button></div>
        <div className="radio-person"><div className={`avatar ${speaking ? "speaking" : ""}`}><Ambulance size={39}/><span>112</span></div><h2>Saha Ekibi Telsiz Anonsu</h2><p>Başlatmak için dokunun; kaydı bitirmek için tekrar dokunun veya anonsu elle girin</p><small>{androidChromeNoSpeech ? "Android Chrome'da canlı PTT açık kalır; mikrofon çakışmasını önlemek için konuşma metne çevrilmez. Manuel anonsları İlet ile tüm katılımcılara gönderin." : browserSpeechSupported ? "Konuşma yazıya çevrildiğinde tarayıcı tanıma servisi kullanılır; destek cihaz ve tarayıcıya göre değişir, ses web hizmetine gönderilebilir." : "Bu tarayıcıda Web Speech API yok; sunucu transkripsiyon servisi denenir, ancak bu önizlemede servis ayarlı değilse metni elle girin."}</small></div>
        <div className="radio-console"><div className="frequency"><span>Telsiz Frekansı</span><span>{speaking ? "Yayın yapılıyor • Kanal 112-A" : transcribing ? "Anons yazıya çevriliyor…" : "Hazır • Kanal 112-A"}</span></div><div className={`waveform ${speaking ? "active" : ""}`}>{Array.from({length:36},(_,i)=><i key={i} style={{height:`${10+Math.abs(Math.sin(i*.73))*27}px`}}/>)}</div><button className={`ptt ${speaking ? "ptt-active" : ""}`} onClick={togglePTT} disabled={transcribing}><Mic size={17}/>{transcribing ? "Anons yazıya çevriliyor…" : speaking ? "Konuşmayı Durdur" : "Konuşmayı Başlat"}</button><div className="manual-box"><label htmlFor="manual">Manuel Anons Yaz / Düzenle:</label><div className="manual-entry"><input id="manual" value={manual} onChange={e=>setManual(e.target.value)} onKeyDown={e=>e.key==="Enter"&&submitAnnouncement()} placeholder="Örn: 58 yaş erkek, göğüs ağrısı, TA 90/60…"/><button onClick={()=>submitAnnouncement()}><Send size={14}/> İlet</button></div><div className="snippets"><button onClick={()=>addSnippet("GKS 15, bilinci açık")}>+ GKS 15 Ekle</button><button onClick={()=>addSnippet("EKG ritmi sinüs taşikardisi / ST elevasyonu mevcut")}>+ EKG Ritmi Ekle</button><button className="danger-chip" onClick={()=>addSnippet("Dilaltı nitrat uygulandı")}>+ Nitrat Uygula (Test)</button></div></div></div>
      </section>
      <section className="panel nlp-panel"><div className="section-title"><h2>Canlı Ses Çözümleme (NLP)</h2><span className="auto-pill"><span/> Otomatik Analiz</span></div><div className="transcript"><p>“{transcript}”</p><div><span>Gönderen: Saha Ekibi</span><time>{logs[0]?.time || "00:00"}</time></div></div><div className="status-list">{statusRow("Yaş ve Cinsiyet", ageOk)}{statusRow("Vital Bulgular", vitalsOk)}{statusRow("GKS Skoru", gksOk)}{statusRow("EKG Ritmi", ecgOk)}</div>{warning && <div className="clinical-warning"><ShieldAlert size={20}/><div><b>Kritik Klinik Uyarı!</b><p>{warning}</p></div></div>}</section>
      <section className="panel kkm-panel"><div className="section-title"><h2>112 KKM Yanıt Seçin</h2><span className="eyebrow">KOMUTA KONTROL</span></div><p className="help">Eksik verileri tamamlamak ve nakil koordinasyonu sağlamak için KKM talimatı seçin:</p><div className="action-list">
        <button className={`action-card ${kkmAction.includes("GKS") ? "selected" : ""}`} onClick={()=>requestInfo("gks")}><IconBadge icon={Clipboard}/><span><b>GKS Bilgisini Sor</b><small>Bilinç durumu ve Glasgow Koma Skalası iste</small></span><ChevronDown size={15}/></button>
        <button className={`action-card ${kkmAction.includes("EKG") ? "selected" : ""}`} onClick={()=>requestInfo("ecg")}><IconBadge icon={Activity}/><span><b>EKG Ritmini İste</b><small>12 derivasyonlu EKG ve ritim analizi talep et</small></span><ChevronDown size={15}/></button>
        <div className="hospital-card"><IconBadge icon={Hospital}/><div><b>Hedef Hastane Ata</b><small>Uygun merkeze nakil onayı ver</small><select value={hospital} onChange={e=>{setHospital(e.target.value);setKkmAction("Hedef Hastane Ata");}}><option value="">-- Hastane Seçin --</option>{hospitals.map(h=><option key={h}>{h}</option>)}</select></div></div>
        <button className={`warning-action ${kkmAction.includes("İlaç") ? "selected" : ""}`} onClick={()=>setKkmAction("KKM İlaç / Kontrendikasyon Uyarısı İlet")}>⚠ KKM İlaç / Kontrendikasyon Uyarısı İlet <span>Seç</span></button>
      </div><div className="selected-action">Seçili KKM Yanıtı: <b>{kkmAction}{hospital && kkmAction.includes("Hedef") ? ` • ${hospital}` : ""}</b></div><button className="send-action" onClick={sendKkm}>Anons Gönder <Send size={15}/></button></section>
    </main>
    <footer className="evaluation"><section className="log-panel"><div className="log-head"><b>İletişim Kaydı ve Süreler</b><button onClick={scoreSimulation}>Skorla</button></div><div className="log-list">{logs.map(l=><div className="log-entry" key={l.id}><time>{l.time}</time><b>{l.sender}</b><span>{l.text}</span></div>)}</div></section><section className="score-panel"><b>Toplam Skor: <strong>{score} / 100</strong></b><span>{score>=75?"Koordinasyon başarılı.":"Süreç devam ediyor…"}</span></section><section className="feedback"><b>Süre Değerlendirmesi: <span className={seconds<180?"ok":"missing"}>{mmss(seconds)} • {seconds<180?"Uygun Koordinasyon":"Süre Aşıldı"}</span></b><p>Hatalı / Eksik Anons: {checks.every(Boolean) ? "Kritik bilgiler eksiksiz iletildi." : `İlk telsiz anonsunda ${[!ageOk&&"yaş/cinsiyet",!vitalsOk&&"vital bulgular",!gksOk&&"GKS",!ecgOk&&"EKG"].filter(Boolean).join(" ve ")} bilgisi belirtilmedi.`}</p></section></footer>
    <div className="disclaimer"><Siren size={15}/> Eğitim simülasyonudur; gerçek hasta verisi girmeyin ve klinik karar için kullanmayın.</div>
    {modal && <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&setModal(null)}><div className="modal"><div className="modal-title"><h2>{modal==="team"?"Ekip Görev Dağılımı":"Vaka Seç / Yeni Vaka"}</h2><button onClick={()=>setModal(null)} aria-label="Kapat"><X/></button></div>{modal==="team" ? <div className="team-editor">{teamDraft.map((m,i)=><label key={i}><span>{m.role}</span><input value={m.name} onChange={e=>setTeamDraft(prev=>prev.map((x,j)=>j===i?{...x,name:e.target.value}:x))}/></label>)}<button className="button button-primary" onClick={()=>{setTeam(teamDraft.map(member => ({ ...member })));setModal(null);}}>Kaydet</button></div> : <><div className="case-options">{cases.map(c=><button key={c.id} onClick={()=>{setCase(c);setModal(null);}}><b>{c.title}</b><small>{c.badge}</small></button>)}</div><div className="new-case"><h3>Yeni vaka ekle</h3><input placeholder="Vaka adı / klinik durum" value={newTitle} onChange={e=>setNewTitle(e.target.value)}/><input placeholder="Örn: 45 Yaş Kadın • TA: 110/70" value={newBadge} onChange={e=>setNewBadge(e.target.value)}/><button className="button button-green" onClick={()=>{if(!newTitle.trim()){toast.error("Vaka adı gerekli.");return;}const c={id:String(uid()),title:`Vaka #${cases.length+1}: ${newTitle}`,badge:newBadge||"Yeni vaka",transcript:`Yeni vaka: ${newTitle}. ${newBadge}`};setCases(prev=>[...prev,c]);setCase(c);setModal(null);setNewTitle("");setNewBadge("");}}>Vakayı Ekle</button></div></>}</div></div>}
  </div>;
}
