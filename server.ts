import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_VOICES = new Set(["Kore", "Puck", "Charon", "Fenrir", "Zephyr"]);
const ALLOWED_MODELS = new Set([
  "gemini-3.8-flash-lite-tts",
  "gemini-3.8-flash-tts",
]);

function getAudioClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

const audioAi = getAudioClient();

interface DialogueTurnInput {
  speaker: string;
  text: string;
  style?: string;
}

interface SpeakerVoiceInput {
  speaker: string;
  voice: string;
}

interface TtsRequestBody {
  mode?: "single" | "multi";
  model?: string;
  text?: string;
  voice?: string;
  language?: string;
  style?: string;
  turns?: DialogueTurnInput[];
  speakers?: SpeakerVoiceInput[];
}

function buildInteractionParams(body: TtsRequestBody) {
  const mode = body.mode === "multi" ? "multi" : "single";

  if (mode === "multi") {
    const turns = Array.isArray(body.turns)
      ? body.turns.filter(
          (t) =>
            t &&
            typeof t.speaker === "string" &&
            t.speaker.trim().length > 0 &&
            typeof t.text === "string" &&
            t.text.trim().length > 0
        )
      : [];

    if (turns.length === 0) {
      return { error: "Please enter at least one dialogue line with text." };
    }

    const speakersRaw = Array.isArray(body.speakers) ? body.speakers : [];
    const speakerMap = new Map<string, string>();
    for (const s of speakersRaw) {
      if (s && typeof s.speaker === "string" && s.speaker.trim()) {
        const voice = ALLOWED_VOICES.has(s.voice) ? s.voice : "Kore";
        speakerMap.set(s.speaker.trim(), voice);
      }
    }

    for (const turn of turns) {
      const name = turn.speaker.trim();
      if (!speakerMap.has(name)) {
        speakerMap.set(name, speakerMap.size % 2 === 0 ? "Puck" : "Kore");
      }
    }

    const speakerConfigs = Array.from(speakerMap.entries()).map(
      ([speaker, voice]) => ({
        speaker,
        voice,
      })
    );

    const input = turns.map((turn) => {
      const speakerName = turn.speaker.trim();
      const styleText =
        typeof turn.style === "string" && turn.style.trim().length > 0
          ? turn.style.trim()
          : undefined;

      return {
        type: "text" as const,
        text: `${speakerName}: ${turn.text.trim()}`,
        annotations: [
          {
            type: "speech_metadata" as const,
            speaker: speakerName,
            ...(styleText ? { style: styleText } : {}),
          },
        ],
      };
    });

    return {
      params: {
        model: "gemini-3.8-flash-tts" as const,
        input,
        response_format: { type: "audio" as const },
        generation_config: {
          speech_config: {
            speakers: speakerConfigs,
          },
        },
        store: false,
      },
    };
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    return { error: "Please enter text to convert to speech." };
  }
  if (text.length > 8000) {
    return { error: "Text exceeds the 8,000 character limit per synthesis." };
  }

  const voice =
    typeof body.voice === "string" && ALLOWED_VOICES.has(body.voice)
      ? body.voice
      : "Kore";
  const language =
    typeof body.language === "string" && body.language.trim().length > 0
      ? body.language.trim()
      : "en-US";
  const style =
    typeof body.style === "string" && body.style.trim().length > 0
      ? body.style.trim()
      : "";
  const model =
    typeof body.model === "string" && ALLOWED_MODELS.has(body.model)
      ? body.model
      : "gemini-3.8-flash-lite-tts";

  return {
    params: {
      model,
      input: [
        {
          type: "text" as const,
          text,
          ...(style
            ? {
                annotations: [
                  {
                    type: "speech_metadata" as const,
                    style,
                  },
                ],
              }
            : {}),
        },
      ],
      response_format: { type: "audio" as const },
      generation_config: {
        speech_config: [
          {
            language,
            voice,
          },
        ],
      },
      store: false,
    },
  };
}

function extractReadableError(err: unknown): { status: number; message: string } {
  if (err && typeof err === "object") {
    const anyErr = err as { status?: number; message?: string };
    const status = typeof anyErr.status === "number" ? anyErr.status : 500;
    const rawMsg =
      typeof anyErr.message === "string"
        ? anyErr.message
        : "Speech synthesis failed.";

    if (status === 403 || rawMsg.includes("PERMISSION_DENIED")) {
      return {
        status: 403,
        message:
          "API key permission denied. Check your GEMINI_API_KEY in Settings > Secrets.",
      };
    }
    if (status === 429 || rawMsg.includes("RESOURCE_EXHAUSTED")) {
      return {
        status: 429,
        message:
          "Rate limit or quota exceeded. Please wait a moment and try again.",
      };
    }
    if (status === 400 && rawMsg.includes("API_KEY_INVALID")) {
      return {
        status: 400,
        message:
          "Invalid GEMINI_API_KEY. Please verify your key in Settings > Secrets.",
      };
    }
    return { status, message: rawMsg };
  }
  return { status: 500, message: "Unexpected error during speech synthesis." };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.post("/api/tts/generate", async (req, res) => {
    const client = audioAi ?? getAudioClient();
    if (!client) {
      res.status(500).json({
        error:
          "GEMINI_API_KEY is not configured. Add it in Settings > Secrets to generate speech.",
      });
      return;
    }

    const built = buildInteractionParams(req.body ?? {});
    if ("error" in built) {
      res.status(400).json({ error: built.error });
      return;
    }

    try {
      const interaction = await client.interactions.create(built.params);
      const audio = interaction.output_audio;

      if (!audio?.data) {
        res.status(502).json({
          error:
            "The model did not return audio output. Try simplifying the text or style prompt.",
        });
        return;
      }

      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || "audio/wav",
        model: built.params.model,
      });
    } catch (err) {
      const parsed = extractReadableError(err);
      res.status(parsed.status).json({ error: parsed.message });
    }
  });

  app.post("/api/tts/stream", async (req, res) => {
    const client = audioAi ?? getAudioClient();
    if (!client) {
      res.status(500).json({
        error:
          "GEMINI_API_KEY is not configured. Add it in Settings > Secrets to stream speech.",
      });
      return;
    }

    const built = buildInteractionParams(req.body ?? {});
    if ("error" in built) {
      res.status(400).json({ error: built.error });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    let closed = false;
    req.on("close", () => {
      closed = true;
    });

    try {
      const stream = await client.interactions.create({
        ...built.params,
        stream: true,
      });

      for await (const event of stream) {
        if (closed) break;
        if (
          event.event_type === "step.delta" &&
          event.delta.type === "audio" &&
          event.delta.data
        ) {
          res.write(
            `data: ${JSON.stringify({ type: "chunk", data: event.delta.data })}\n\n`
          );
        }
      }

      if (!closed) {
        res.write(
          `data: ${JSON.stringify({ type: "done", model: built.params.model })}\n\n`
        );
        res.end();
      }
    } catch (err) {
      if (!closed) {
        const parsed = extractReadableError(err);
        res.write(
          `data: ${JSON.stringify({ type: "error", error: parsed.message })}\n\n`
        );
        res.end();
      }
    }
  });

  const isProduction = process.env.NODE_ENV === "production";
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Application build not found.");
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`Cadence TTS server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
