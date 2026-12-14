import type { LiveServerMessage, Session } from "@google/genai";
import { requestLiveToken } from "../lib/ai";

/**
 * اتصال واقعی Gemini Live (WebSocket) با SDK رسمی @google/genai و توکن موقت.
 * • کلید اصلی هرگز در مرورگر نیست؛ توکن از ai-gateway گرفته می‌شود (هر جلسه‌ی جدید = کلید بعدی چرخش).
 * • خروجی بومی صوتی + رونوشت متنی همیشگی؛ پخش صوت فقط وقتی کاربر روشن کند.
 * • قطع‌ووصل: با handle بازیابی جلسه و همان توکن (تا پیش از انقضا) دوباره متصل می‌شود.
 */

export type LiveStatus = "idle" | "connecting" | "connected" | "reconnecting" | "closed" | "queued" | "error";

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveCallbacks {
  onStatus(status: LiveStatus, message?: string): void;
  onTextDelta(delta: string): void;
  onTurnComplete(): void;
  onInterrupted(): void;
  onToolCall(calls: LiveToolCall[]): void;
}

/* ───────── پخش صوت PCM16 (24kHz) با صف زمان‌بندی‌شده ───────── */
class PcmPlayer {
  private ctx: AudioContext | null = null;
  private nextTime = 0;
  private sources = new Set<AudioBufferSourceNode>();

  private ensure() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor({ sampleRate: 24000 });
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  enqueue(base64: string, mimeType?: string) {
    const rateMatch = /rate=(\d+)/.exec(mimeType ?? "");
    const rate = rateMatch ? Number(rateMatch[1]) : 24000;
    const ctx = this.ensure();
    const bin = atob(base64);
    const samples = Math.floor(bin.length / 2);
    if (samples === 0) return;
    const buffer = ctx.createBuffer(1, samples, rate);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) {
      const lo = bin.charCodeAt(i * 2);
      const hi = bin.charCodeAt(i * 2 + 1);
      let v = (hi << 8) | lo;
      if (v >= 0x8000) v -= 0x10000;
      ch[i] = v / 0x8000;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);
    const start = Math.max(ctx.currentTime + 0.03, this.nextTime);
    src.start(start);
    this.nextTime = start + buffer.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  stop() {
    for (const s of this.sources) {
      try { s.stop(); } catch { /* قبلاً متوقف شده */ }
    }
    this.sources.clear();
    this.nextTime = 0;
  }

  async dispose() {
    this.stop();
    if (this.ctx) await this.ctx.close().catch(() => undefined);
    this.ctx = null;
  }
}

export class LiveAssistant {
  private session: Session | null = null;
  private token: string | null = null;
  private apiVersion = "v1alpha";
  private model = "gemini-4-live";
  private expiresAt = 0;
  private resumeHandle: string | null = null;
  private userClosed = false;
  private connecting: Promise<boolean> | null = null;
  private lastOpenResumed = false;
  private player = new PcmPlayer();
  voiceEnabled = false;

  constructor(private cb: LiveCallbacks) {}

  setVoice(on: boolean) {
    this.voiceEnabled = on;
    if (!on) this.player.stop();
  }

  stopAudio() {
    this.player.stop();
  }

  get isOpen() {
    return this.session !== null;
  }

  /** شروع جلسه‌ی جدید: توکن تازه (کلید بعدی در چرخش Pool دستیار) */
  async ensureConnected(): Promise<boolean> {
    if (this.session) return true;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const canResume = this.token && this.resumeHandle && Date.now() < this.expiresAt - 15_000;
      this.lastOpenResumed = Boolean(canResume);
      if (!canResume) {
        this.cb.onStatus("connecting");
        const t = await requestLiveToken(this.voiceEnabled);
        if (!t.ok || !t.token) {
          this.cb.onStatus(t.queued ? "queued" : "error", t.message);
          return false;
        }
        this.token = t.token;
        this.apiVersion = t.apiVersion ?? "v1alpha";
        this.model = t.model ?? "gemini-4-live";
        this.expiresAt = t.expiresAt ? new Date(t.expiresAt).getTime() : Date.now() + 25 * 60_000;
        this.resumeHandle = null;
      } else {
        this.cb.onStatus("reconnecting");
      }
      return this.open();
    })().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async open(): Promise<boolean> {
    try {
      const { GoogleGenAI } = await import("@google/genai");
      const ai = new GoogleGenAI({ apiKey: this.token!, httpOptions: { apiVersion: this.apiVersion } });
      this.userClosed = false;
      this.session = await ai.live.connect({
        model: this.model,
        // پیکربندی اصلی در توکن قفل است؛ فقط handle بازیابی از کلاینت ارسال می‌شود
        config: { sessionResumption: this.resumeHandle ? { handle: this.resumeHandle } : {} },
        callbacks: {
          onopen: () => this.cb.onStatus("connected"),
          onmessage: (m: LiveServerMessage) => this.handle(m),
          onerror: () => this.cb.onStatus("error", "خطا در اتصال زنده به دستیار."),
          onclose: () => {
            this.session = null;
            this.player.stop();
            if (this.userClosed) {
              this.cb.onStatus("closed");
              return;
            }
            // قطع غیرمنتظره: اگر handle و توکن معتبر داریم، بازیابی خودکار
            if (this.resumeHandle && this.token && Date.now() < this.expiresAt - 15_000) {
              void this.ensureConnected();
            } else {
              this.token = null;
              this.cb.onStatus("closed", "جلسه‌ی دستیار پایان یافت؛ با پیام بعدی جلسه‌ی تازه آغاز می‌شود.");
            }
          },
        },
      });
      return true;
    } catch {
      this.session = null;
      this.token = null;
      this.resumeHandle = null;
      this.cb.onStatus("error", "اتصال به Gemini Live برقرار نشد.");
      return false;
    }
  }

  private handle(m: LiveServerMessage) {
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) {
      this.resumeHandle = m.sessionResumptionUpdate.newHandle;
    }
    if (m.goAway) {
      // سرور به‌زودی اتصال را می‌بندد؛ onclose بازیابی را انجام می‌دهد
      this.cb.onStatus("reconnecting", "تمدید اتصال…");
    }
    if (m.toolCall?.functionCalls?.length) {
      this.cb.onToolCall(
        m.toolCall.functionCalls.map((f) => ({ id: f.id ?? "", name: f.name ?? "", args: (f.args ?? {}) as Record<string, unknown> }))
      );
    }
    const sc = m.serverContent;
    if (!sc) return;
    if (sc.interrupted) {
      this.player.stop();
      this.cb.onInterrupted();
    }
    if (sc.outputTranscription?.text) this.cb.onTextDelta(sc.outputTranscription.text);
    for (const part of sc.modelTurn?.parts ?? []) {
      if (part.text && !part.thought) this.cb.onTextDelta(part.text);
      if (part.inlineData?.data && this.voiceEnabled && (part.inlineData.mimeType ?? "").startsWith("audio/")) {
        this.player.enqueue(part.inlineData.data, part.inlineData.mimeType);
      }
    }
    if (sc.turnComplete) this.cb.onTurnComplete();
  }

  /**
   * ارسال پیام متنی. اگر جلسه‌ی Live تازه ساخته شده باشد (نه بازیابی‌شده)، پیام‌های قبلی همان مکالمه
   * به‌عنوان زمینه فرستاده می‌شوند تا پس از قطع اتصال یا بازکردن مکالمه‌ی قدیمی، گفت‌وگو ادامه پیدا کند.
   */
  async sendText(text: string, history?: Array<{ role: "user" | "model"; text: string }>): Promise<boolean> {
    const wasOpen = this.session !== null;
    const ok = await this.ensureConnected();
    if (!ok || !this.session) return false;
    this.player.stop(); // وقفه‌ی کاربر: پخش قبلی قطع می‌شود
    if (!wasOpen && !this.lastOpenResumed && history && history.length > 0) {
      this.session.sendClientContent({ turns: history.map((h) => ({ role: h.role, parts: [{ text: h.text }] })), turnComplete: false });
    }
    this.session.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: true });
    return true;
  }

  sendToolResponses(responses: Array<{ id: string; name: string; response: Record<string, unknown> }>) {
    if (!this.session) return;
    this.session.sendToolResponse({ functionResponses: responses });
  }

  async close() {
    this.userClosed = true;
    this.token = null;
    this.resumeHandle = null;
    try { this.session?.close(); } catch { /* بسته شده */ }
    this.session = null;
    await this.player.dispose();
  }
}
