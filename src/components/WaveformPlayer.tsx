import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  analyzeWavBytes,
  downloadWavBytes,
  formatBytes,
  formatTimecode,
} from "../utils/audio";

interface WaveformPlayerProps {
  wavBytes: Uint8Array | null;
  title: string;
  voiceLabel: string;
  modelLabel: string;
  isSynthesizing: boolean;
  isStreaming: boolean;
  streamChunkCount: number;
  autoPlaySignal: number;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export function WaveformPlayer({
  wavBytes,
  title,
  voiceLabel,
  modelLabel,
  isSynthesizing,
  isStreaming,
  streamChunkCount,
  autoPlaySignal,
}: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const barContainerRef = useRef<HTMLDivElement | null>(null);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isLooping, setIsLooping] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  const analysis = useMemo(() => {
    if (!wavBytes || wavBytes.byteLength === 0) {
      return null;
    }
    return analyzeWavBytes(wavBytes, 88);
  }, [wavBytes]);

  useEffect(() => {
    if (!wavBytes || wavBytes.byteLength === 0) {
      setAudioUrl(null);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    const copy = new Uint8Array(wavBytes.byteLength);
    copy.set(wavBytes);
    const blob = new Blob([copy], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    setAudioUrl(url);
    setCurrentTime(0);
    setIsPlaying(false);
    if (analysis) {
      setDuration(analysis.durationSec);
    }

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [wavBytes, analysis]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = playbackRate;
    audio.loop = isLooping;
    audio.volume = isMuted ? 0 : volume;
  }, [playbackRate, isLooping, isMuted, volume]);

  useEffect(() => {
    if (autoPlaySignal === 0 || !audioUrl) return;
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  }, [autoPlaySignal, audioUrl]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  const skipBack = () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    const next = Math.max(0, audio.currentTime - 5);
    audio.currentTime = next;
    setCurrentTime(next);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = barContainerRef.current;
    const audio = audioRef.current;
    if (!container || !audio || !audioUrl || duration <= 0) return;

    const rect = container.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width)
    );
    const targetTime = ratio * duration;
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = barContainerRef.current;
    if (!container || !audioUrl) return;
    const rect = container.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width)
    );
    setHoverRatio(ratio);
  };

  const handleDownload = () => {
    if (!wavBytes) return;
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    downloadWavBytes(wavBytes, slug || "cadence-speech");
  };

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const bars = analysis?.peaks ?? Array.from({ length: 88 }, (_, i) => {
    if (isStreaming) {
      const wave = 0.25 + 0.55 * Math.abs(Math.sin((i + streamChunkCount) * 0.35));
      return wave;
    }
    return 0.14;
  });

  return (
    <section
      aria-label="Audio mastering player"
      className="rounded-xl bg-[#0F172A] text-slate-100 border border-slate-800 p-5"
    >
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="auto"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            if (!isLooping) setIsPlaying(false);
          }}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-white truncate">
            {isStreaming
              ? "Streaming live PCM audio..."
              : isSynthesizing
              ? "Synthesizing audio..."
              : wavBytes
              ? title || "Synthesized Take"
              : "Audio Mastering Deck"}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5 tabular-nums">
            <span>{voiceLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{modelLabel}</span>
            {analysis && (
              <>
                <span aria-hidden="true">·</span>
                <span>{Math.round(analysis.sampleRate / 1000)} kHz WAV</span>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(analysis.byteSize)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
            {formatTimecode(currentTime)} / {formatTimecode(duration)}
          </span>
        </div>
      </div>

      {/* Interactive Waveform Bar */}
      <div
        ref={barContainerRef}
        role="slider"
        aria-label="Audio timeline scrubber"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        tabIndex={audioUrl ? 0 : -1}
        onClick={handleSeek}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverRatio(null)}
        onKeyDown={(e) => {
          const audio = audioRef.current;
          if (!audio || !audioUrl) return;
          if (e.key === "ArrowRight") {
            const next = Math.min(duration, audio.currentTime + 2);
            audio.currentTime = next;
            setCurrentTime(next);
          } else if (e.key === "ArrowLeft") {
            const next = Math.max(0, audio.currentTime - 2);
            audio.currentTime = next;
            setCurrentTime(next);
          }
        }}
        className={`relative h-16 flex items-center gap-[2px] px-1 rounded-lg bg-slate-900/80 border border-slate-800/90 select-none ${
          audioUrl ? "cursor-pointer" : "cursor-default"
        }`}
      >
        {bars.map((peak, idx) => {
          const barRatio = idx / bars.length;
          const isPlayed = audioUrl ? barRatio <= progressRatio : false;
          const isHovered =
            hoverRatio !== null && barRatio <= hoverRatio && !isPlayed;
          const heightPct = Math.max(10, Math.round(peak * 92));

          return (
            <div
              key={idx}
              className="flex-1 h-full flex items-center justify-center"
            >
              <div
                style={{ height: `${heightPct}%` }}
                className={`w-full rounded-xs transition-colors duration-100 ${
                  isStreaming
                    ? "bg-blue-400/85"
                    : isPlayed
                    ? "bg-blue-500"
                    : isHovered
                    ? "bg-slate-500"
                    : audioUrl
                    ? "bg-slate-700"
                    : "bg-slate-800"
                }`}
              />
            </div>
          );
        })}

        {hoverRatio !== null && audioUrl && (
          <div
            style={{ left: `${hoverRatio * 100}%` }}
            className="pointer-events-none absolute top-1 bottom-1 w-px bg-slate-300/60"
          />
        )}
      </div>

      {/* Transport Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 mt-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            disabled={!audioUrl || isSynthesizing}
            aria-label={isPlaying ? "Pause audio" : "Play audio"}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          >
            {isPlaying ? (
              <>
                <Pause className="w-4 h-4" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Play</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={skipBack}
            disabled={!audioUrl || isSynthesizing}
            title="Rewind 5 seconds"
            aria-label="Rewind 5 seconds"
            className="inline-flex items-center justify-center h-10 w-10 rounded-lg border border-slate-700 bg-slate-800/70 hover:bg-slate-800 disabled:opacity-40 text-slate-200 transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={cycleSpeed}
            disabled={!audioUrl}
            aria-label={`Playback speed ${playbackRate}x`}
            className="inline-flex items-center justify-center h-10 px-3 rounded-lg border border-slate-700 bg-slate-800/70 hover:bg-slate-800 disabled:opacity-40 font-mono text-xs text-slate-200 transition-colors tabular-nums whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          >
            {playbackRate}x
          </button>

          <button
            type="button"
            onClick={() => setIsLooping((prev) => !prev)}
            disabled={!audioUrl}
            aria-pressed={isLooping}
            aria-label="Toggle loop playback"
            title="Loop playback"
            className={`inline-flex items-center justify-center h-10 w-10 rounded-lg border transition-colors shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 ${
              isLooping
                ? "border-blue-500 bg-blue-600/20 text-blue-300"
                : "border-slate-700 bg-slate-800/70 hover:bg-slate-800 text-slate-300"
            }`}
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMuted((prev) => !prev)}
              aria-label={isMuted ? "Unmute" : "Mute"}
              className="inline-flex items-center justify-center h-9 w-9 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              aria-label="Playback volume"
              onChange={(e) => {
                const next = Number(e.target.value);
                setVolume(next);
                if (next > 0 && isMuted) setIsMuted(false);
              }}
              className="w-20 accent-blue-500 cursor-pointer"
            />
          </div>

          <button
            type="button"
            onClick={handleDownload}
            disabled={!wavBytes || isSynthesizing}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          >
            <Download className="w-4 h-4" />
            <span>Download WAV</span>
          </button>
        </div>
      </div>
    </section>
  );
}
