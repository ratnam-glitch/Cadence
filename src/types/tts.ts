export type VoiceId = "Kore" | "Puck" | "Charon" | "Fenrir" | "Zephyr";

export type SynthesisMode = "single" | "multi";

export type TtsModel = "gemini-3.8-flash-lite-tts" | "gemini-3.8-flash-tts";

export type DeliveryMode = "wav" | "stream";

export interface VoiceProfile {
  id: VoiceId;
  name: string;
  timbre: string;
  register: string;
  bestFor: string;
  sampleLine: string;
}

export interface LanguageOption {
  code: string;
  label: string;
}

export interface StylePreset {
  id: string;
  label: string;
  prompt: string;
}

export interface DialogueTurn {
  id: string;
  speaker: string;
  text: string;
  style: string;
}

export interface SpeakerProfile {
  speaker: string;
  voice: VoiceId;
}

export interface SampleScript {
  id: string;
  title: string;
  mode: SynthesisMode;
  voice?: VoiceId;
  language?: string;
  style?: string;
  text?: string;
  speakers?: SpeakerProfile[];
  turns?: Array<{ speaker: string; text: string; style: string }>;
}

export interface HistoryItem {
  id: string;
  createdAt: number;
  mode: SynthesisMode;
  model: TtsModel;
  title: string;
  previewText: string;
  voiceSummary: string;
  language: string;
  styleSummary: string;
  durationSec: number;
  byteSize: number;
  audioBase64?: string;
  mimeType: string;
}

export const VOICES: VoiceProfile[] = [
  {
    id: "Kore",
    name: "Kore",
    timbre: "Clear & balanced",
    register: "Mid-range · Neutral",
    bestFor: "Product explainers, news briefings, documentation narration",
    sampleLine:
      "Welcome to today's morning briefing. Three engineering milestones shipped ahead of schedule.",
  },
  {
    id: "Puck",
    name: "Puck",
    timbre: "Bright & energetic",
    register: "Upper-mid · Expressive",
    bestFor: "Podcast hosting, conversational dialogue, upbeat trailers",
    sampleLine:
      "Wait until you hear how fast this synthesis pipeline runs—it feels instantaneous.",
  },
  {
    id: "Charon",
    name: "Charon",
    timbre: "Deep & resonant",
    register: "Low · Measured",
    bestFor: "Documentary narration, audiobooks, dramatic monologues",
    sampleLine:
      "Beyond the outer ridge, the observatory lights flickered on one by one against the frost.",
  },
  {
    id: "Fenrir",
    name: "Fenrir",
    timbre: "Warm & authoritative",
    register: "Low-mid · Grounded",
    bestFor: "Executive briefings, training modules, keynote introductions",
    sampleLine:
      "Clarity begins when we strip away noise and focus purely on the signal.",
  },
  {
    id: "Zephyr",
    name: "Zephyr",
    timbre: "Calm & airy",
    register: "Soft · Steady",
    bestFor: "Guided mindfulness, accessibility readers, calm tutorials",
    sampleLine:
      "Take a slow breath in, settle your shoulders, and follow along at your own pace.",
  },
];

export const LANGUAGES: LanguageOption[] = [
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "es-ES", label: "Spanish (Spain)" },
  { code: "fr-FR", label: "French (France)" },
  { code: "de-DE", label: "German (Germany)" },
  { code: "it-IT", label: "Italian (Italy)" },
  { code: "pt-BR", label: "Portuguese (Brazil)" },
  { code: "ja-JP", label: "Japanese" },
  { code: "ko-KR", label: "Korean" },
  { code: "hi-IN", label: "Hindi" },
];

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: "none",
    label: "Natural Default",
    prompt: "",
  },
  {
    id: "anchor",
    label: "Broadcast Anchor",
    prompt: "Clear, crisp, authoritative news anchor pacing",
  },
  {
    id: "storyteller",
    label: "Warm Storyteller",
    prompt: "Warm, unhurried, expressive audiobook narrator",
  },
  {
    id: "guide",
    label: "Calm Instructor",
    prompt: "Patient, gentle, reassuring tutorial guide",
  },
  {
    id: "excited",
    label: "Upbeat Host",
    prompt: "Enthusiastic, bright, smiling podcast presenter",
  },
  {
    id: "whisper",
    label: "Intimate Close-Mic",
    prompt: "Soft-spoken, close-mic, thoughtful and understated",
  },
];

export const EXPRESSIVE_CUES = [
  { label: "<breath>", token: "<breath>", note: "Natural inhale pause" },
  { label: "<laugh>", token: "<laugh>", note: "Warm chuckle" },
  { label: "<gasp>", token: "<gasp>", note: "Sudden surprise" },
  { label: "|yeah|", token: "|yeah|", note: "Soft backchannel" },
  { label: "|mhm|", token: "|mhm|", note: "Listening cue" },
];

export const SAMPLE_SCRIPTS: SampleScript[] = [
  {
    id: "briefing",
    title: "Morning Tech Briefing",
    mode: "single",
    voice: "Kore",
    language: "en-US",
    style: "Clear, crisp, authoritative news anchor pacing",
    text: "Good morning. In today's studio briefing, real-time neural speech synthesis reaches sub-second streaming latency, allowing creators to direct tone, pacing, and multi-speaker chemistry directly from plain text.",
  },
  {
    id: "podcast-duo",
    title: "Podcast Studio Dialogue",
    mode: "multi",
    speakers: [
      { speaker: "Alex", voice: "Puck" },
      { speaker: "Sam", voice: "Kore" },
    ],
    turns: [
      {
        speaker: "Alex",
        style: "Enthusiastic, bright podcast host",
        text: "Welcome back to Soundstage! <breath> Today we are testing live multi-speaker voice direction.",
      },
      {
        speaker: "Sam",
        style: "Curious, articulate co-host",
        text: "Honestly, |yeah| the subtle pauses and natural breathing cues make it sound like we are sharing one studio mic.",
      },
      {
        speaker: "Alex",
        style: "Amused, energetic",
        text: "<laugh> Right? Try adjusting the delivery style on any line and listen to how the cadence shifts.",
      },
    ],
  },
  {
    id: "observatory",
    title: "Documentary Narration",
    mode: "single",
    voice: "Charon",
    language: "en-US",
    style: "Measured, cinematic documentary narrator with dramatic pauses",
    text: "High above the Atacama plateau, where the air holds scarcely a trace of moisture, forty-two radio dishes turn in silent unison toward the center of the Milky Way.",
  },
  {
    id: "mindfulness",
    title: "Guided Focus Reset",
    mode: "single",
    voice: "Zephyr",
    language: "en-US",
    style: "Soft-spoken, calm, unhurried mindfulness coach",
    text: "Pause for a moment between tasks. <breath> Notice the weight of your hands resting on the desk, let your jaw unclench, and take one steady breath before continuing.",
  },
];
