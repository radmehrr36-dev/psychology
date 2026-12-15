import { GoogleGenAI, Modality } from "@google/genai";
import fs from "node:fs";

const text = fs.readFileSync("C:/Users/radme/Desktop/apis.txt", "utf8");
const key = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("AQ."))!;

const candidates = ["gemini-live", "gemini-4-live", "gemini-live-2.5-flash-preview", "gemini-2.0-flash-live-preview-04-09"];
const out: Array<Record<string, unknown>> = [];

for (const model of candidates) {
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: "v1alpha" } });
  let firstMsg: unknown = null;
  let errMsg: string | null = null;
  try {
    const session = await ai.live.connect({
      model,
      config: { responseModalities: [Modality.TEXT], systemInstruction: "پاسخ کوتاه بده." },
      callbacks: {
        onmessage: (m) => { if (!firstMsg) firstMsg = m; },
        onerror: (e) => { errMsg = e?.message ?? String(e); },
      },
    });
    session.sendClientContent({ turns: [{ role: "user", parts: [{ text: "سلام، فقط بگو OK" }] }], turnComplete: true });
    await new Promise((r) => setTimeout(r, 8000));
    session.close();
    out.push({ model, connected: true, gotMessage: Boolean(firstMsg), sample: JSON.stringify(firstMsg ?? null).slice(0, 200), err: errMsg });
  } catch (e) {
    out.push({ model, connected: false, err: e instanceof Error ? e.message.slice(0, 300) : String(e) });
  }
}
console.info(JSON.stringify(out, null, 2));
