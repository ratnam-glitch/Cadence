import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Users,
  Volume2,
} from "lucide-react";
import {
  DeliveryMode,
  DialogueTurn,
  EXPRESSIVE_CUES,
  HistoryItem,
  LANGUAGES,
  SAMPLE_SCRIPTS,
  STYLE_PRESETS,
  SpeakerProfile,
  SynthesisMode,
  TtsModel,
  VOICES,
  VoiceId,
  VoiceProfile,
} from "./types/tts";
import {
  PcmStreamPlayer,
  analyzeWavBytes,
  base64ToUint8Array,
  uint8ArrayToBase64,
  wrapPcmInWav,
} from "./utils/audio";
import { WaveformPlayer } from "./components/WaveformPlayer";
import { HistoryView } from "./components/HistoryView";
import { VoiceDirectoryView } from "./components/VoiceDirectoryView";

type ActiveTab = "studio" | "voices" | "history";

const HISTORY_STORAGE_KEY = "cadence_tts_history_v1";

function loadInitialHistory(): HistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistorySafely(items: HistoryItem[]) {
  const trimmed = items.slice(0, 10);
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Drop audio payloads from older entries if storage quota is tight
    const compact = trimmed.map((item, idx) =>
      idx < 3 ? item : { ...item, audioBase64: undefined }
    );
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore if browser storage is unavailable
    }
  }
}

function makeTurnId() {
  return `turn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("studio");

  // Studio configuration state
  const [mode, setMode] = useState<SynthesisMode>("single");
  const [voice, setVoice] = useState<VoiceId>("Kore");
  const [language, setLanguage] = useState<string>("en-US");
  const [stylePrompt, setStylePrompt] = useState<string>(
    SAMPLE_SCRIPTS[0].style || ""
  );
  const [singleText, setSingleText] = useState<string>(
    SAMPLE_SCRIPTS[0].text || ""
  );
  const [useExpressiveModel, setUseExpressiveModel] = useState<boolean>(false);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("wav");
  const [sampleIndex, setSampleIndex] = useState<number>(0);

  // Multi-speaker state
  const [speakers, setSpeakers] = useState<SpeakerProfile[]>([
    { speaker: "Alex", voice: "Puck" },
    { speaker: "Sam", voice: "Kore" },
  ]);
  const [turns, setTurns] = useState<DialogueTurn[]>(() =>
    (SAMPLE_SCRIPTS[1].turns || []).map((t) => ({
      id: makeTurnId(),
      speaker: t.speaker,
      text: t.text,
      style: t.style,
    }))
  );
  const [focusedTurnId, setFocusedTurnId] = useState<string | null>(null);
  const singleTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Synthesis & playback state
  const [isSynthesizing, setIsSynthesizing] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [streamChunkCount, setStreamChunkCount] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [currentWav, setCurrentWav] = useState<Uint8Array | null>(null);
  const [currentTakeTitle, setCurrentTakeTitle] = useState<string>(
    "Morning Tech Briefing"
  );
  const [currentVoiceLabel, setCurrentVoiceLabel] = useState<string>("Kore");
  const [currentModelLabel, setCurrentModelLabel] = useState<string>(
    "Standard TTS"
  );
  const [autoPlaySignal, setAutoPlaySignal] = useState<number>(0);

  const [history, setHistory] = useState<HistoryItem[]>(loadInitialHistory);

  const abortRef = useRef<AbortController | null>(null);
  const streamPlayerRef = useRef<PcmStreamPlayer | null>(null);

  useEffect(() => {
    saveHistorySafely(history);
  }, [history]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      streamPlayerRef.current?.stop();
    };
  }, []);

  const effectiveModel: TtsModel = useMemo(() => {
    if (mode === "multi" || useExpressiveModel) {
      return "gemini-3.8-flash-tts";
    }
    return "gemini-3.8-flash-lite-tts";
  }, [mode, useExpressiveModel]);

  const textStats = useMemo(() => {
    const source =
      mode === "single"
        ? singleText
        : turns.map((t) => t.text).join(" ");
    const trimmed = source.trim();
    const chars = trimmed.length;
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const estSeconds = Math.max(1, Math.round((words / 150) * 60));
    return { chars, words, estSeconds };
  }, [mode, singleText, turns]);

  const stopActiveSynthesis = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    streamPlayerRef.current?.stop();
    streamPlayerRef.current = null;
    setIsSynthesizing(false);
    setIsStreaming(false);
  }, []);

  const recordHistoryTake = useCallback(
    (
      wavBytes: Uint8Array,
      takeTitle: string,
      previewText: string,
      voiceSummary: string,
      styleSummary: string,
      usedModel: TtsModel
    ) => {
      const analysis = analyzeWavBytes(wavBytes);
      const item: HistoryItem = {
        id: `take-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        mode,
        model: usedModel,
        title: takeTitle,
        previewText:
          previewText.length > 140
            ? `${previewText.slice(0, 140)}...`
            : previewText,
        voiceSummary,
        language,
        styleSummary,
        durationSec: analysis.durationSec,
        byteSize: wavBytes.byteLength,
        audioBase64: uint8ArrayToBase64(wavBytes),
        mimeType: "audio/wav",
      };
      setHistory((prev) => [item, ...prev].slice(0, 12));
    },
    [mode, language]
  );

  const handleSynthesize = useCallback(async () => {
    if (isSynthesizing) {
      stopActiveSynthesis();
      return;
    }

    setErrorMessage(null);

    if (mode === "single" && !singleText.trim()) {
      setErrorMessage("Enter some text in the script editor before generating.");
      return;
    }

    if (
      mode === "multi" &&
      turns.every((t) => !t.text.trim())
    ) {
      setErrorMessage("Add at least one non-empty dialogue line.");
      return;
    }

    const payload =
      mode === "single"
        ? {
            mode: "single",
            model: effectiveModel,
            text: singleText.trim(),
            voice,
            language,
            style: stylePrompt.trim(),
          }
        : {
            mode: "multi",
            model: "gemini-3.8-flash-tts",
            speakers,
            turns: turns
              .filter((t) => t.text.trim().length > 0)
              .map((t) => ({
                speaker: t.speaker,
                text: t.text.trim(),
                style: t.style.trim(),
              })),
          };

    const takeTitle =
      mode === "single"
        ? singleText.trim().split(/[.!?\n]/)[0].slice(0, 48) || "Single Take"
        : `${speakers.map((s) => s.speaker).join(" & ")} Dialogue`;

    const voiceSummary =
      mode === "single"
        ? `${voice} (${language})`
        : speakers.map((s) => `${s.speaker}: ${s.voice}`).join(", ");

    const modelLabel =
      effectiveModel === "gemini-3.8-flash-tts"
        ? "Expressive TTS"
        : "Standard TTS";

    const previewText =
      mode === "single"
        ? singleText.trim()
        : turns
            .filter((t) => t.text.trim())
            .map((t) => `${t.speaker}: ${t.text.trim()}`)
            .join(" / ");

    const styleSummary =
      mode === "single"
        ? stylePrompt.trim()
        : turns
            .map((t) => t.style.trim())
            .filter(Boolean)
            .slice(0, 2)
            .join(" · ");

    const controller = new AbortController();
    abortRef.current = controller;
    setIsSynthesizing(true);

    if (deliveryMode === "stream") {
      setIsStreaming(true);
      setStreamChunkCount(0);

      const player = new PcmStreamPlayer();
      streamPlayerRef.current = player;
      await player.ensureRunning().catch(() => {});

      const pcmParts: Uint8Array[] = [];

      try {
        const response = await fetch("/api/tts/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const errJson = await response.json().catch(() => ({}));
          throw new Error(
            errJson.error || `Streaming request failed (${response.status}).`
          );
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          buffer = events.pop() ?? "";

          for (const rawEvent of events) {
            const line = rawEvent
              .split("\n")
              .find((l) => l.startsWith("data: "));
            if (!line) continue;
            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;

            const parsed = JSON.parse(jsonStr) as {
              type: "chunk" | "done" | "error";
              data?: string;
              error?: string;
            };

            if (parsed.type === "error") {
              throw new Error(parsed.error || "Streaming synthesis error.");
            }

            if (parsed.type === "chunk" && parsed.data) {
              const chunk = base64ToUint8Array(parsed.data);
              pcmParts.push(chunk);
              player.enqueuePcmChunk(chunk);
              setStreamChunkCount((c) => c + 1);
            }
          }
        }

        const totalLen = pcmParts.reduce((sum, p) => sum + p.byteLength, 0);
        if (totalLen > 0) {
          const combinedPcm = new Uint8Array(totalLen);
          let offset = 0;
          for (const part of pcmParts) {
            combinedPcm.set(part, offset);
            offset += part.byteLength;
          }
          const wavBytes = wrapPcmInWav(combinedPcm);
          setCurrentWav(wavBytes);
          setCurrentTakeTitle(takeTitle);
          setCurrentVoiceLabel(voiceSummary);
          setCurrentModelLabel(modelLabel);
          recordHistoryTake(
            wavBytes,
            takeTitle,
            previewText,
            voiceSummary,
            styleSummary,
            effectiveModel
          );
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setErrorMessage(
            err instanceof Error ? err.message : "Failed to stream speech."
          );
        }
      } finally {
        setIsSynthesizing(false);
        setIsStreaming(false);
        abortRef.current = null;
      }
      return;
    }

    // Standard unary WAV synthesis
    try {
      const response = await fetch("/api/tts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as {
        audioBase64?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || `Request failed (${response.status}).`);
      }

      if (!data.audioBase64) {
        throw new Error("No audio data returned by the server.");
      }

      const wavBytes = base64ToUint8Array(data.audioBase64);
      setCurrentWav(wavBytes);
      setCurrentTakeTitle(takeTitle);
      setCurrentVoiceLabel(voiceSummary);
      setCurrentModelLabel(modelLabel);
      setAutoPlaySignal((n) => n + 1);

      recordHistoryTake(
        wavBytes,
        takeTitle,
        previewText,
        voiceSummary,
        styleSummary,
        effectiveModel
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setErrorMessage(
          err instanceof Error ? err.message : "Failed to generate speech."
        );
      }
    } finally {
      setIsSynthesizing(false);
      abortRef.current = null;
    }
  }, [
    isSynthesizing,
    stopActiveSynthesis,
    mode,
    singleText,
    turns,
    effectiveModel,
    voice,
    language,
    stylePrompt,
    speakers,
    deliveryMode,
    recordHistoryTake,
  ]);

  const loadSample = useCallback((idx: number) => {
    const sample = SAMPLE_SCRIPTS[idx % SAMPLE_SCRIPTS.length];
    setErrorMessage(null);
    setActiveTab("studio");
    if (sample.mode === "single") {
      setMode("single");
      setVoice(sample.voice || "Kore");
      setLanguage(sample.language || "en-US");
      setStylePrompt(sample.style || "");
      setSingleText(sample.text || "");
      if (sample.text?.includes("<") || sample.text?.includes("|")) {
        setUseExpressiveModel(true);
      }
    } else {
      setMode("multi");
      setSpeakers(
        sample.speakers || [
          { speaker: "Alex", voice: "Puck" },
          { speaker: "Sam", voice: "Kore" },
        ]
      );
      setTurns(
        (sample.turns || []).map((t) => ({
          id: makeTurnId(),
          speaker: t.speaker,
          text: t.text,
          style: t.style,
        }))
      );
    }
  }, []);

  const handleCycleSample = () => {
    const next = (sampleIndex + 1) % SAMPLE_SCRIPTS.length;
    setSampleIndex(next);
    loadSample(next);
  };

  const insertCue = (token: string) => {
    if (mode === "single") {
      setUseExpressiveModel(true);
      const el = singleTextareaRef.current;
      if (el) {
        const start = el.selectionStart ?? singleText.length;
        const end = el.selectionEnd ?? singleText.length;
        const prefix =
          start > 0 && !singleText[start - 1].match(/\s/) ? " " : "";
        const suffix =
          end < singleText.length && !singleText[end].match(/\s/) ? " " : "";
        const updated =
          singleText.slice(0, start) +
          prefix +
          token +
          suffix +
          singleText.slice(end);
        setSingleText(updated);
        requestAnimationFrame(() => {
          el.focus();
          const pos = start + prefix.length + token.length + suffix.length;
          el.setSelectionRange(pos, pos);
        });
      } else {
        setSingleText((prev) => `${prev.trim()} ${token}`.trim());
      }
      return;
    }

    const targetId = focusedTurnId || turns[0]?.id;
    if (!targetId) return;
    setTurns((prev) =>
      prev.map((t) =>
        t.id === targetId
          ? {
              ...t,
              text: t.text.trim() ? `${t.text.trim()} ${token}` : token,
            }
          : t
      )
    );
  };

  const addDialogueTurn = () => {
    const lastSpeaker = turns[turns.length - 1]?.speaker;
    const nextSpeaker =
      speakers.find((s) => s.speaker !== lastSpeaker)?.speaker ||
      speakers[0]?.speaker ||
      "Alex";
    const newId = makeTurnId();
    setTurns((prev) => [
      ...prev,
      { id: newId, speaker: nextSpeaker, text: "", style: "" },
    ]);
    setFocusedTurnId(newId);
  };

  const updateSpeakerName = (index: number, newName: string) => {
    const oldName = speakers[index]?.speaker;
    setSpeakers((prev) =>
      prev.map((s, i) => (i === index ? { ...s, speaker: newName } : s))
    );
    if (oldName && newName.trim()) {
      setTurns((prev) =>
        prev.map((t) =>
          t.speaker === oldName ? { ...t, speaker: newName } : t
        )
      );
    }
  };

  const handlePlayHistoryTake = (item: HistoryItem) => {
    if (!item.audioBase64) return;
    const bytes = base64ToUint8Array(item.audioBase64);
    setCurrentWav(bytes);
    setCurrentTakeTitle(item.title);
    setCurrentVoiceLabel(item.voiceSummary);
    setCurrentModelLabel(
      item.model === "gemini-3.8-flash-tts" ? "Expressive TTS" : "Standard TTS"
    );
    setActiveTab("studio");
    setAutoPlaySignal((n) => n + 1);
  };

  const handleLoadHistoryIntoEditor = (item: HistoryItem) => {
    setErrorMessage(null);
    if (item.mode === "single") {
      setMode("single");
      setSingleText(item.previewText);
      setStylePrompt(item.styleSummary);
    } else {
      setMode("multi");
    }
    if (item.audioBase64) {
      setCurrentWav(base64ToUint8Array(item.audioBase64));
      setCurrentTakeTitle(item.title);
      setCurrentVoiceLabel(item.voiceSummary);
    }
    setActiveTab("studio");
  };

  const handleSelectVoiceFromDirectory = (profile: VoiceProfile) => {
    setMode("single");
    setVoice(profile.id);
    setSingleText(profile.sampleLine);
    setStylePrompt("");
    setActiveTab("studio");
  };

  const handleKeyDownShortcut = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSynthesize();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("studio");
            }}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Cadence
          </a>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: "studio", label: "Studio" },
                { id: "voices", label: "Voices" },
                {
                  id: "history",
                  label:
                    history.length > 0
                      ? `History (${history.length})`
                      : "History",
                },
              ] as const
            ).map((navItem) => {
              const isActive = activeTab === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => setActiveTab(navItem.id)}
                  className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? "border-blue-600 text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-900"
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleCycleSample}
              className="h-9 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Load Sample
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-6 py-8">
        {activeTab === "voices" && (
          <VoiceDirectoryView
            activeVoice={voice}
            onSelectVoice={handleSelectVoiceFromDirectory}
          />
        )}

        {activeTab === "history" && (
          <HistoryView
            items={history}
            onPlayTake={handlePlayHistoryTake}
            onLoadIntoEditor={handleLoadHistoryIntoEditor}
            onDeleteTake={(id) =>
              setHistory((prev) => prev.filter((item) => item.id !== id))
            }
            onClearAll={() => setHistory([])}
            onGoToStudio={() => setActiveTab("studio")}
          />
        )}

        {activeTab === "studio" && (
          <div
            onKeyDown={handleKeyDownShortcut}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
          >
            {/* Left Workbench: Script Editor + Mastering Player */}
            <div className="lg:col-span-8 flex flex-col gap-6 min-w-0">
              <section
                aria-label="Speech script editor"
                className="rounded-xl border border-slate-200 bg-white p-6"
              >
                {/* Mode Switcher + Sample Selector */}
                <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setMode("single");
                        setErrorMessage(null);
                      }}
                      className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        mode === "single"
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>Single Speaker</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMode("multi");
                        setErrorMessage(null);
                      }}
                      className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        mode === "multi"
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Multi-Speaker Dialogue</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <select
                      aria-label="Sample script presets"
                      value=""
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        if (!Number.isNaN(idx)) {
                          setSampleIndex(idx);
                          loadSample(idx);
                        }
                      }}
                      className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-600 cursor-pointer"
                    >
                      <option value="" disabled>
                        Sample Scripts...
                      </option>
                      {SAMPLE_SCRIPTS.map((s, idx) => (
                        <option key={s.id} value={idx}>
                          {s.title}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage(null);
                        if (mode === "single") {
                          setSingleText("");
                          singleTextareaRef.current?.focus();
                        } else {
                          const freshId = makeTurnId();
                          setTurns([
                            {
                              id: freshId,
                              speaker: speakers[0]?.speaker || "Alex",
                              text: "",
                              style: "",
                            },
                          ]);
                          setFocusedTurnId(freshId);
                        }
                      }}
                      className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {/* Editor Body */}
                {mode === "single" ? (
                  <div className="pt-5 space-y-4">
                    <textarea
                      ref={singleTextareaRef}
                      value={singleText}
                      onChange={(e) => setSingleText(e.target.value)}
                      rows={8}
                      maxLength={8000}
                      placeholder="Type or paste the text you want to hear spoken..."
                      aria-label="Text to convert to speech"
                      className="w-full resize-y min-h-[200px] rounded-lg border border-slate-200 bg-[#F8FAFC] p-4 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition-colors"
                    />

                    {/* Expressive Cue Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-500 mr-1">
                          Insert cue:
                        </span>
                        {EXPRESSIVE_CUES.slice(0, 3).map((cue) => (
                          <button
                            key={cue.token}
                            type="button"
                            onClick={() => insertCue(cue.token)}
                            title={cue.note}
                            className="h-7 px-2.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300 font-mono text-xs text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {cue.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                        <span>{textStats.chars} / 8,000 chars</span>
                        <span aria-hidden="true">·</span>
                        <span>{textStats.words} words</span>
                        <span aria-hidden="true">·</span>
                        <span>~{textStats.estSeconds}s est.</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="pt-5 space-y-4">
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                      {turns.map((turn, index) => (
                        <div
                          key={turn.id}
                          className="p-4 bg-white space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <span className="font-mono text-xs text-slate-400 tabular-nums w-5">
                                {String(index + 1).padStart(2, "0")}
                              </span>
                              <select
                                aria-label={`Speaker for line ${index + 1}`}
                                value={turn.speaker}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setTurns((prev) =>
                                    prev.map((t) =>
                                      t.id === turn.id
                                        ? { ...t, speaker: val }
                                        : t
                                    )
                                  );
                                }}
                                className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600 cursor-pointer"
                              >
                                {speakers.map((s) => (
                                  <option key={s.speaker} value={s.speaker}>
                                    {s.speaker} ({s.voice})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-center gap-2 flex-1 min-w-[200px] max-w-sm">
                              <input
                                type="text"
                                value={turn.style}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setTurns((prev) =>
                                    prev.map((t) =>
                                      t.id === turn.id
                                        ? { ...t, style: val }
                                        : t
                                    )
                                  );
                                }}
                                placeholder="Delivery style (e.g., Curious, warm)"
                                aria-label={`Delivery style for line ${
                                  index + 1
                                }`}
                                className="w-full h-8 px-2.5 rounded-md border border-slate-200 bg-white text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (turns.length <= 1) return;
                                  setTurns((prev) =>
                                    prev.filter((t) => t.id !== turn.id)
                                  );
                                }}
                                disabled={turns.length <= 1}
                                aria-label={`Remove line ${index + 1}`}
                                className="inline-flex items-center justify-center h-8 w-8 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <textarea
                            rows={2}
                            value={turn.text}
                            onFocus={() => setFocusedTurnId(turn.id)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setTurns((prev) =>
                                prev.map((t) =>
                                  t.id === turn.id ? { ...t, text: val } : t
                                )
                              );
                            }}
                            placeholder={`What does ${turn.speaker} say?`}
                            aria-label={`Dialogue text for ${turn.speaker}`}
                            className="w-full resize-y rounded-md border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-blue-600"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={addDialogueTurn}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Line</span>
                        </button>
                        <span className="text-slate-300 mx-1" aria-hidden="true">
                          |
                        </span>
                        {EXPRESSIVE_CUES.map((cue) => (
                          <button
                            key={cue.token}
                            type="button"
                            onClick={() => insertCue(cue.token)}
                            title={cue.note}
                            className="h-8 px-2.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 font-mono text-xs text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {cue.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                        <span>{turns.length} lines</span>
                        <span aria-hidden="true">·</span>
                        <span>~{textStats.estSeconds}s est.</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Error Alert */}
                {errorMessage && (
                  <div
                    role="alert"
                    className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
                  >
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {/* Primary Action Bar */}
                <div className="mt-5 pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>
                      {mode === "single"
                        ? `Voice: ${voice}`
                        : `Cast: ${speakers.map((s) => s.speaker).join(" & ")}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {deliveryMode === "stream"
                        ? "Live PCM Stream (24 kHz)"
                        : "Mastering WAV (24 kHz)"}
                    </span>
                    <span aria-hidden="true" className="hidden sm:inline">
                      ·
                    </span>
                    <span className="hidden sm:inline font-mono">
                      Ctrl/Cmd + Enter
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleSynthesize}
                    className={`inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                      isSynthesizing
                        ? "bg-slate-900 hover:bg-slate-800 text-white"
                        : "bg-blue-600 hover:bg-blue-700 text-white"
                    }`}
                  >
                    {isSynthesizing ? (
                      <>
                        {isStreaming ? (
                          <Square className="w-4 h-4" />
                        ) : (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        )}
                        <span>
                          {isStreaming ? "Stop Stream" : "Synthesizing..."}
                        </span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4" />
                        <span>
                          {deliveryMode === "stream"
                            ? "Stream Speech"
                            : "Generate Speech"}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </section>

              {/* Waveform Mastering Deck */}
              <WaveformPlayer
                wavBytes={currentWav}
                title={currentTakeTitle}
                voiceLabel={currentVoiceLabel}
                modelLabel={currentModelLabel}
                isSynthesizing={isSynthesizing}
                isStreaming={isStreaming}
                streamChunkCount={streamChunkCount}
                autoPlaySignal={autoPlaySignal}
              />
            </div>

            {/* Right Sidebar: Voice & Delivery Controls */}
            <aside
              aria-label="Voice and delivery configuration"
              className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-6 space-y-6"
            >
              {mode === "single" ? (
                <>
                  {/* Voice Selector */}
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 mb-3">
                      Voice Selection
                    </h2>
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                      {VOICES.map((v) => {
                        const selected = voice === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => setVoice(v.id)}
                            className={`w-full text-left px-3.5 py-2.5 transition-colors flex items-center justify-between gap-3 cursor-pointer ${
                              selected
                                ? "bg-blue-50/70 text-slate-900"
                                : "bg-white hover:bg-slate-50 text-slate-700"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`text-sm font-medium ${
                                    selected
                                      ? "text-blue-700"
                                      : "text-slate-900"
                                  }`}
                                >
                                  {v.name}
                                </span>
                                <span className="text-xs text-slate-500 truncate">
                                  {v.timbre}
                                </span>
                              </div>
                            </div>
                            <span
                              aria-hidden="true"
                              className={`w-3.5 h-3.5 rounded-full border shrink-0 flex items-center justify-center ${
                                selected
                                  ? "border-blue-600 bg-blue-600"
                                  : "border-slate-300 bg-white"
                              }`}
                            >
                              {selected && (
                                <span className="w-1.5 h-1.5 rounded-full bg-white" />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Language */}
                  <div>
                    <label
                      htmlFor="tts-language"
                      className="block text-sm font-semibold text-slate-900 mb-2"
                    >
                      Language & Accent
                    </label>
                    <select
                      id="tts-language"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-600 cursor-pointer"
                    >
                      {LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Style & Voice Direction */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="tts-style"
                        className="text-sm font-semibold text-slate-900"
                      >
                        Style Direction
                      </label>
                      <select
                        aria-label="Apply style preset"
                        value=""
                        onChange={(e) => {
                          const found = STYLE_PRESETS.find(
                            (p) => p.id === e.target.value
                          );
                          if (found) setStylePrompt(found.prompt);
                        }}
                        className="h-7 px-2 rounded-md border border-slate-200 bg-slate-50 text-xs text-slate-700 focus:outline-none focus:border-blue-600 cursor-pointer"
                      >
                        <option value="" disabled>
                          Presets...
                        </option>
                        {STYLE_PRESETS.map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <input
                      id="tts-style"
                      type="text"
                      value={stylePrompt}
                      onChange={(e) => setStylePrompt(e.target.value)}
                      placeholder="e.g., Warm, unhurried documentary narrator"
                      className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  {/* Synthesis Engine */}
                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          Expressive Voice Design
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Enables vocal cues like &lt;breath&gt; and custom personas.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={useExpressiveModel}
                        aria-label="Toggle Expressive Voice Design"
                        onClick={() => setUseExpressiveModel((v) => !v)}
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                          useExpressiveModel ? "bg-blue-600" : "bg-slate-200"
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                            useExpressiveModel
                              ? "translate-x-5"
                              : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Multi-Speaker Cast */}
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Speaker Cast
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Assign names and voices for your dialogue script.
                      </p>
                    </div>

                    <div className="space-y-3">
                      {speakers.map((sp, idx) => (
                        <div
                          key={idx}
                          className="p-3.5 rounded-lg border border-slate-200 bg-[#F8FAFC] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-slate-500">
                              Speaker {idx + 1}
                            </span>
                            <span className="font-mono text-xs text-slate-400">
                              {sp.voice}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={sp.speaker}
                              onChange={(e) =>
                                updateSpeakerName(idx, e.target.value)
                              }
                              aria-label={`Speaker ${idx + 1} name`}
                              placeholder="Name"
                              className="h-9 px-2.5 rounded-md border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                            />
                            <select
                              value={sp.voice}
                              aria-label={`Speaker ${idx + 1} voice`}
                              onChange={(e) => {
                                const val = e.target.value as VoiceId;
                                setSpeakers((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, voice: val } : item
                                  )
                                );
                              }}
                              className="h-9 px-2.5 rounded-md border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-600 cursor-pointer"
                            >
                              {VOICES.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-start gap-2 rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 leading-relaxed">
                      <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                      <span>
                        Multi-speaker mode uses natural turn pacing and supports inline cues like{" "}
                        <code className="font-mono text-slate-800">
                          &lt;breath&gt;
                        </code>{" "}
                        and{" "}
                        <code className="font-mono text-slate-800">|yeah|</code>
                        .
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* Delivery Mode Toggle (Shared) */}
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <p className="text-sm font-semibold text-slate-900">
                  Playback Mode
                </p>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("wav")}
                    className={`py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      deliveryMode === "wav"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Full WAV
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("stream")}
                    className={`py-2 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      deliveryMode === "stream"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Live Stream
                  </button>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {deliveryMode === "stream"
                    ? "Plays incoming 24 kHz audio chunks immediately as they generate, then saves the final WAV."
                    : "Generates a complete 24 kHz WAV file with instant waveform scrubbing."}
                </p>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
