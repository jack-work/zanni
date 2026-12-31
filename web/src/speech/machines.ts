import {
  AudioSession, browserMedia, captureFrames, languageHere, openAudio, setPlatformSession, voce,
  type VocePlayer,
} from "zanni-react/speech";
import { LiveWords, type SocketLike } from "./live-words";
import { Reader, type LiveSound } from "./reader";
import { openRecording } from "./recording-file";
import { ElementSound } from "./stored-sound";
import { SESSION_MS, Wire, type Service } from "./wire";

export const LEVEL_VAR = "--sp-level";
const CLIP = "speech-page";
const VOICE_PCM = { format: "pcm", rate: 24000, bits: 16, channels: 1 };

function dial(url: URL): SocketLike {
  return new WebSocket(url.href) as unknown as SocketLike;
}

function writeLevel(value: number): void {
  document.documentElement.style.setProperty(LEVEL_VAR, value.toFixed(2));
}

function watchPage(leave: (why: "hidden" | "gone") => void): () => void {
  const hidden = () => {
    if (document.visibilityState === "hidden") leave("hidden");
  };
  const gone = () => leave("gone");
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", gone);
  return () => {
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", gone);
  };
}

function screenLight(): (on: boolean) => void {
  let wanted = false;
  let lock: WakeLockSentinel | null = null;
  const release = () => {
    void lock?.release().catch(() => {});
    lock = null;
  };
  return (on) => {
    wanted = on;
    if (!on) release();
    else void navigator.wakeLock?.request("screen").then((got) => {
      release();
      lock = got;
      if (!wanted) release();
    }).catch(() => {});
  };
}

function liveSound(drained: () => void): LiveSound {
  const player = voce.create(document, {
    audioId: "",
    src: () => "",
    status: () => Promise.resolve(0),
    change: (_state, event) => {
      if (event === "drained") drained();
    },
  }) as VocePlayer & { position(): number };
  return {
    start: () => player.start(VOICE_PCM),
    push: (pcm) => void player.push(pcm),
    end: () => player.end(""),
    stop: () => {
      player.stop();
      player.destroy();
    },
    seconds: () => player.position(),
  };
}

export interface Speech {
  readonly words: LiveWords;
  readonly reader: Reader;
  readonly service: () => Service;
  readonly subscribe: (fn: () => void) => () => void;
  openFile(file: File): void;
  unlock(): void;
}

export function createSpeech(stamp: (url: URL) => URL): Speech {
  const wire = new Wire(stamp);
  const session = new AudioSession({ setType: setPlatformSession });
  const listeners = new Set<() => void>();
  let service: Service = { state: "asking" };
  let stored: ElementSound | null = null;

  const reader = new Reader({
    open: (voice) => dial(wire.voice(voice)),
    live: liveSound,
    stored: (on) => (stored = new ElementSound((id) => wire.clip(id), on)),
    sounding: (on) => {
      session.clip(CLIP, on);
      if (!on) voce.rest(window);
    },
  });
  const words = new LiveWords({
    media: browserMedia(),
    now: () => performance.now(),
    sessionMs: () => (service.state === "ready" && service.limits.stt?.session_ms) || SESSION_MS,
    open: () => dial(wire.words(languageHere())),
    openAudio,
    capture: captureFrames,
    recording: (on) => {
      if (on) reader.stop();
      session.record(on);
      voce.record(window, on);
    },
    awake: screenLight(),
    watch: watchPage,
    level: writeLevel,
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (id) => window.clearTimeout(id as number),
  });

  const ask = async () => {
    const answer = await wire.service();
    service = answer;
    if (answer.state === "ready" && !reader.snapshot().voice) reader.setVoice(answer.voice);
    for (const fn of [...listeners]) fn();
  };
  void ask();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && service.state === "absent") void ask();
  });
  window.addEventListener("pagehide", () => reader.stop());

  return {
    words,
    reader,
    service: () => service,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    openFile: (file) => words.openFile((signal) => openRecording(file, service, wire, signal)),
    unlock: () => {
      session.clip(CLIP, true);
      voce.unlock(window);
      stored?.unlock();
    },
  };
}
