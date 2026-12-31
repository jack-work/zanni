import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cutText } from "./cut";
import type { ListenState } from "./live-words";
import type { Speech } from "./machines";

type Side = "speak" | "listen";

const SPEEDS = [0.8, 1, 1.25, 1.5, 1.75, 2];

const LISTENING: Record<ListenState, string> = {
  unsupported: "This browser cannot record. You can open a recording.",
  idle: "",
  asking: "Waiting for the microphone.",
  recording: "Listening.",
  opening: "Opening the recording.",
  playing: "Reading the recording.",
  finishing: "Finishing.",
};

export function voiceName(voice: string): string {
  const [language, region, name = voice] = voice.split("-");
  const plain = name.replace(/(Multilingual|Turbo|Neural|HD)+.*$/, "");
  try {
    const languages = new Intl.DisplayNames(["en"], { type: "language" });
    return `${plain}, ${languages.of(`${language}-${region}`)}`;
  } catch {
    return plain;
  }
}

export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function sideFromAddress(): Side {
  return location.hash === "#speak" ? "speak" : "listen";
}

function showStart(part: HTMLElement): void {
  part.scrollIntoView({ block: "start", behavior: "smooth" });
}

function Speak({ speech }: { speech: Speech }) {
  const { reader } = speech;
  const at = useSyncExternalStore(reader.subscribe, reader.snapshot);
  const service = useSyncExternalStore(speech.subscribe, speech.service);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(true);
  const here = useRef<HTMLButtonElement>(null);
  const going = at.state !== "idle";

  useEffect(() => {
    if (going && here.current) showStart(here.current);
  }, [at.part, going]);

  const play = (part?: number) => {
    speech.unlock();
    if (editing) {
      reader.load(cutText(text));
      setEditing(false);
    }
    reader.play(part);
  };
  const note = service.state === "absent" ? "Reading aloud is not connected yet."
    : at.note || (at.state === "waiting" ? "Waiting for the voice." : "");

  return (
    <>
      <div className="sp-body">
        {editing ? (
          <textarea className="sp-text" aria-label="Text to read aloud"
            placeholder="Paste a text here." value={text}
            onChange={(e) => setText(e.target.value)} />
        ) : (
          <div className="sp-parts">
            {at.parts.map((part, i) => (
              <button key={i} type="button" className="sp-part"
                ref={i === at.part ? here : undefined}
                aria-current={i === at.part ? "true" : undefined} onClick={(e) => {
                  play(i);
                  showStart(e.currentTarget);
                }}>
                {part.trim()}
              </button>
            ))}
          </div>
        )}
      </div>
      <footer className="sp-controls">
        <p className="sp-note" role="status">{note}</p>
        <div className="sp-row">
          <label className="sp-pick">
            <span>Voice</span>
            <select value={at.voice} disabled={service.state !== "ready"} onChange={(e) => {
              if (going) speech.unlock();
              reader.setVoice(e.target.value);
            }}>
              {service.state === "ready"
                ? service.voices.map((v) => <option key={v} value={v}>{voiceName(v)}</option>)
                : <option value="">None yet</option>}
            </select>
          </label>
          <label className="sp-pick sp-pick-speed">
            <span>Speed</span>
            <select value={at.speed} onChange={(e) => reader.setSpeed(Number(e.target.value))}>
              {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
            </select>
          </label>
        </div>
        <div className="sp-row">
          {going
            ? <button type="button" className="sp-main" onClick={() => reader.stop()}>Stop</button>
            : <button type="button" className="sp-main"
                disabled={service.state !== "ready" || !text.trim()} onClick={() => play()}>
                Play
              </button>}
          {!editing && <button type="button" className="sp-side" onClick={() => {
            reader.stop();
            setEditing(true);
          }}>Edit text</button>}
        </div>
      </footer>
    </>
  );
}

function Listen({ speech }: { speech: Speech }) {
  const { words } = speech;
  const at = useSyncExternalStore(words.subscribe, words.snapshot);
  const away = useSyncExternalStore(speech.subscribe, speech.service).state === "absent";
  const [copied, setCopied] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const resting = at.state === "idle" || at.state === "unsupported";
  const told = at.note || LISTENING[at.state];
  const note = copied || (away && resting ? "Listening is not connected yet." : told);
  const text = [at.firm, at.pale].filter(Boolean).join(" ");

  useEffect(() => {
    if (!resting) end.current?.scrollIntoView({ block: "end" });
  }, [text, resting]);
  useEffect(() => setCopied(""), [text]);

  const copy = () => {
    const written = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("none"));
    written.then(
      () => setCopied("Copied."),
      () => setCopied("Could not copy. Select the words instead."),
    );
  };

  return (
    <>
      <div className="sp-body">
        <div className="sp-words">
          {at.firm && <span>{at.firm}</span>}
          {at.pale && <span className="sp-pale">{at.firm && " "}{at.pale}</span>}
          {!text && <span className="sp-hint">The words appear here while you talk.</span>}
          <div ref={end} />
        </div>
      </div>
      <footer className="sp-controls">
        <p
          className="sp-note"
          role="status"
          data-failed={(at.failed && note === at.note) || undefined}
        >
          {note}
        </p>
        <div className="sp-row sp-meter">
          <span className="sp-time">
            {clock(at.heardMs)}{at.totalMs > 0 && ` of ${clock(at.totalMs)}`}
          </span>
          <span className="sp-level" aria-hidden="true" />
        </div>
        <div className="sp-row">
          {resting
            ? <button type="button" className="sp-main"
                disabled={away || at.state === "unsupported"}
                onClick={() => words.record()}>{at.quiet ? "Go on" : "Record"}</button>
            : <button type="button" className="sp-main" disabled={at.state === "finishing"}
                onClick={() => words.stop()}>Stop</button>}
          <button type="button" className="sp-side" disabled={away || !resting}
            onClick={() => file.current?.click()}>Open a recording</button>
          <input ref={file} type="file" hidden aria-label="Recording"
            accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg" onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = "";
            if (chosen) speech.openFile(chosen);
          }} />
        </div>
        <div className="sp-row">
          <button type="button" className="sp-side" disabled={!text} onClick={copy}>Copy</button>
          <button type="button" className="sp-side" disabled={!text || !resting}
            onClick={() => words.clear()}>Clear</button>
        </div>
      </footer>
    </>
  );
}

export function SpeechPage({ speech }: { speech: Speech }) {
  const [side, setSide] = useState(sideFromAddress);
  const choose = (next: Side) => {
    setSide(next);
    history.replaceState(null, "", `#${next}`);
  };
  return (
    <main className="sp">
      <h1 className="sp-title">Speech</h1>
      <nav className="sp-sides" aria-label="Speech">
        {(["speak", "listen"] as const).map((name) => (
          <button key={name} type="button" aria-pressed={side === name}
            onClick={() => choose(name)}>
            {name === "speak" ? "Speak" : "Listen"}
          </button>
        ))}
      </nav>
      <section className="sp-panel" hidden={side !== "speak"}><Speak speech={speech} /></section>
      <section className="sp-panel" hidden={side !== "listen"}><Listen speech={speech} /></section>
    </main>
  );
}
