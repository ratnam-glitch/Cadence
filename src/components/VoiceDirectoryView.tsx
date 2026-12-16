import React from "react";
import { ArrowRight } from "lucide-react";
import { EXPRESSIVE_CUES, VOICES, VoiceProfile } from "../types/tts";

interface VoiceDirectoryViewProps {
  activeVoice: string;
  onSelectVoice: (profile: VoiceProfile) => void;
}

export function VoiceDirectoryView({
  activeVoice,
  onSelectVoice,
}: VoiceDirectoryViewProps) {
  return (
    <div className="space-y-8">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Voice Roster & Expression Guide
        </h1>
        <p className="text-sm text-slate-600 mt-1 max-w-2xl">
          Five distinct neural voice profiles tuned for clarity, pacing, and expressive delivery. Select any profile to load its sample line directly into the Studio.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
        {VOICES.map((voice) => {
          const isSelected = activeVoice === voice.id;
          return (
            <div
              key={voice.id}
              className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 p-5"
            >
              <div className="space-y-1.5 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="text-base font-semibold text-slate-900 font-display">
                    {voice.name}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{voice.timbre}</span>
                  <span aria-hidden="true">·</span>
                  <span>{voice.register}</span>
                  {isSelected && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-blue-600">
                        Active in Studio
                      </span>
                    </>
                  )}
                </div>

                <p className="text-sm text-slate-600">
                  Best for: {voice.bestFor}
                </p>

                <p className="text-sm text-slate-800 italic pt-1">
                  "{voice.sampleLine}"
                </p>
              </div>

              <div className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectVoice(voice)}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white hover:border-blue-600 hover:text-blue-600 text-slate-900 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>Load in Studio</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Expressive Cues & Backchanneling
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Available when using Expressive Voice Design or Multi-Speaker Dialogue mode. Insert these inline cues directly into your script.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Cue Syntax</th>
                <th className="py-2.5 px-4">Effect</th>
                <th className="py-2.5 px-4">Example Usage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {EXPRESSIVE_CUES.map((cue) => (
                <tr key={cue.token} className="h-11">
                  <td className="py-2.5 px-4 font-mono text-xs text-blue-700">
                    {cue.token}
                  </td>
                  <td className="py-2.5 px-4 text-slate-700">{cue.note}</td>
                  <td className="py-2.5 px-4 text-slate-500">
                    {cue.token === "<breath>" &&
                      "Let's pause for a second. <breath> Here is the key takeaway."}
                    {cue.token === "<laugh>" &&
                      "<laugh> I didn't expect that result either."}
                    {cue.token === "<gasp>" &&
                      "<gasp> Wait—did that really ship today?"}
                    {cue.token === "|yeah|" &&
                      "Sam: That's true, |yeah| we tested it yesterday."}
                    {cue.token === "|mhm|" &&
                      "Sam: Keep going, |mhm| that makes total sense."}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
