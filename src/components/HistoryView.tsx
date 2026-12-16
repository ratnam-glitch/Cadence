import React, { useMemo, useState } from "react";
import { Download, Play, Search, Trash2, ArrowUpRight } from "lucide-react";
import { HistoryItem, SynthesisMode } from "../types/tts";
import {
  base64ToUint8Array,
  downloadWavBytes,
  formatBytes,
  formatTimecode,
} from "../utils/audio";

interface HistoryViewProps {
  items: HistoryItem[];
  onPlayTake: (item: HistoryItem) => void;
  onLoadIntoEditor: (item: HistoryItem) => void;
  onDeleteTake: (id: string) => void;
  onClearAll: () => void;
  onGoToStudio: () => void;
}

export function HistoryView({
  items,
  onPlayTake,
  onLoadIntoEditor,
  onDeleteTake,
  onClearAll,
  onGoToStudio,
}: HistoryViewProps) {
  const [query, setQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | SynthesisMode>("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (modeFilter !== "all" && item.mode !== modeFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.previewText.toLowerCase().includes(q) ||
        item.voiceSummary.toLowerCase().includes(q) ||
        item.styleSummary.toLowerCase().includes(q)
      );
    });
  }, [items, query, modeFilter]);

  const handleDownload = (item: HistoryItem) => {
    if (!item.audioBase64) return;
    const bytes = base64ToUint8Array(item.audioBase64);
    const slug = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    downloadWavBytes(bytes, slug || "cadence-take");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Saved Takes
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Recent synthesized recordings stored locally in this browser for instant playback and export.
          </p>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Clear History
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
          <h2 className="text-base font-semibold text-slate-900">
            No saved takes yet
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto">
            Synthesize a single-speaker clip or a multi-speaker dialogue in the Studio to see your recordings listed here.
          </p>
          <button
            type="button"
            onClick={onGoToStudio}
            className="mt-5 inline-flex items-center justify-center h-10 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            Open Studio
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search scripts, voices, or styles..."
                aria-label="Search saved takes"
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: "all", label: "All Takes" },
                  { id: "single", label: "Single Speaker" },
                  { id: "multi", label: "Dialogue" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setModeFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    modeFilter === tab.id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No takes match your current search or filter.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filtered.map((item) => {
                  const dateLabel = new Date(item.createdAt).toLocaleString(
                    undefined,
                    {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    }
                  );

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 hover:bg-slate-50/80 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                          <span className="font-medium text-slate-700">
                            {item.mode === "multi"
                              ? "Multi-Speaker"
                              : "Single Speaker"}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{item.voiceSummary}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimecode(item.durationSec)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(item.byteSize)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{dateLabel}</span>
                        </div>
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {item.previewText}
                        </p>
                        {item.styleSummary && (
                          <p className="text-xs text-slate-500 truncate">
                            Direction: {item.styleSummary}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onPlayTake(item)}
                          disabled={!item.audioBase64}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Play</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onLoadIntoEditor(item)}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span>Load Text</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownload(item)}
                          disabled={!item.audioBase64}
                          aria-label="Download WAV"
                          title="Download WAV"
                          className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Download className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteTake(item.id)}
                          aria-label="Delete take"
                          title="Delete take"
                          className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-600 text-slate-500 transition-colors shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
