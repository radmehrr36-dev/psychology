import { GoogleGenAI, Modality } from "@google/genai";
import fs from "node:fs";

const text = fs.readFileSync("C:/Users/radme/Desktop/apis.txt", "utf8");
const key = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith("AQ."))!;

const candidates = ["gemini-4-live", "gemini-live-2.5-flash-preview", "gemini-2.0-flash-live-preview-04-09", "gemini-4-argon"];
const out: Array<Record<string, unknown>> = [];

for (const model of candidates) {
  try {
    const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: "v1alpha" } });
    const now = Date.now();
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        liveConnectConstraints: {
          model,
          config: { responseModalities: [Modality.AUDIO], outputAudioTranscription: {}, systemInstruction: "test" },
        },
        lockAdditionalFields: [],
      },
    });
    out.push({ model, ok: Boolean(token?.name), name: token?.name?.slice(0, 24) });
  } catch (e) {
    out.push({ model, ok: false, err: e instanceof Error ? e.message.slice(0, 200) : String(e) });
  }
}
console.info(JSON.stringify(out, null, 2));
