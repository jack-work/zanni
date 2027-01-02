import { Composer as ZComposer, Hints, Pill, Tray, attachGlyph, glyphs, voiceGlyph } from "../../index";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Plain, bytes } from "../../index";
import { ACCEPT, MAX_FILES, kindWord } from "../lib/attach";
import { addFilesAtom, attachingAtom, removeAttachmentAtom } from "../state/attach";
import { bootAtom } from "../state/boot";
import { linkAtom, runningAtom, turnsAtom } from "../state/aria";
import { composerAtom, composerFocusAtom, composerNoteAtom, draftAtom, keyOf, lineBackAtom, sendAtom } from "../state/composer";
import { COMMAND_OFF, commandAtom, commandSourcesAtom, helpOpenAtom, runCommandAtom } from "../state/command";
import { knownOutfitsAtom } from "../state/outfits";
import { pitSnapAtom, pitViewAtom } from "../state/pit";
import { clearHandsFreeAtom, endHandsFreeAtom, handsFreeAtom, handsFreeKeyAtom, handsFreeLive, handsFreeSentAtom, muteHandsFreeAtom, resumeHandsFreeAtom, speakHandsFreeAtom, stopReadingAtom } from "../state/hands-free";
import { applyCandidate, suggest, type Candidate } from "../lib/command";
import { QueuePile } from "./queue-pile";
import { SignedOut } from "./signed-out";
import { UnsentHere } from "./unsent";
import type { Attended } from "../state/route";

function CommandHints({ line, why, shut, onPick, onShut, onOpen, tab, esc }: { line: string; why: string; shut: boolean; onPick: (item: Candidate) => void; onShut: () => void; onOpen: () => void; tab: { current: (() => void) | undefined }; esc: { current: (() => boolean) | undefined } }) {
  const sources = useAtomValue(commandSourcesAtom);
  const loadOutfits = useSetAtom(knownOutfitsAtom);
  const suggestions = useMemo(() => suggest(line, sources), [line, sources]);
  const first = suggestions.items.find((c) => !c.off);
  const closable = line !== "" && !shut && suggestions.items.length > 0;
  useEffect(() => {
    void loadOutfits();
  }, [loadOutfits]);
  useEffect(() => {
    tab.current = shut ? onOpen : first ? () => onPick(first) : undefined;
    return () => {
      tab.current = undefined;
    };
  }, [first, shut, onPick, onOpen, tab]);
  useEffect(() => {
    esc.current = () => {
      if (!closable) return false;
      onShut();
      return true;
    };
    return () => {
      esc.current = undefined;
    };
  }, [closable, onShut, esc]);
  return (
    <Hints
      chips={(shut ? [] : suggestions.items).map((c) => ({ key: c.text, label: c.label, help: c.help, off: c.off }))}
      onPick={(key) => {
        const item = suggestions.items.find((c) => c.text === key);
        if (item) onPick(item);
      }}
      {...(why ? { refusal: why } : suggestions.hint?.refusal ? { refusal: suggestions.hint.refusal } : suggestions.hint ? { usage: suggestions.hint.usage, help: suggestions.hint.help } : {})}
    />
  );
}

function HandsFreeReplies({ attended, awaiting, after }: { attended: Attended; awaiting: string; after: number }) {
  const { client, aria } = attended;
  const speakHands = useSetAtom(speakHandsFreeAtom);
  const turns = useAtomValue(turnsAtom(client, aria));
  useEffect(() => {
    if (!awaiting) return;
    const said = (t: (typeof turns)[number]) => (t.input?.parts ?? []).map((p) => p.text).join(" ").trim();
    const reply = turns.filter((t) => t.turn > after && said(t) === awaiting.trim()).sort((a, b) => a.turn - b.turn)[0];
    if (reply) speakHands(reply.turn);
  }, [awaiting, after, turns, speakHands]);
  return null;
}

export const Composer = memo(function Composer({ attended, toBottom }: { attended: Attended; toBottom: () => void }) {
  const { client, aria, store } = attended;
  const key = keyOf(store, aria);
  const [draft, setDraft] = useAtom(draftAtom(key));
  const comp = useAtomValue(composerAtom(key));
  const running = useAtomValue(runningAtom(client, aria));
  const link = useAtomValue(linkAtom);
  const send = useSetAtom(sendAtom);
  const clearNote = useSetAtom(composerNoteAtom);
  const focusTick = useAtomValue(composerFocusAtom);
  const live = link === "live";
  const lineBack = useSetAtom(lineBackAtom);
  useEffect(() => {
    if (live) lineBack(key);
  }, [live, key, lineBack]);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const [cmd, setCmd] = useAtom(commandAtom(key));
  const runCommand = useSetAtom(runCommandAtom);
  const setView = useSetAtom(pitViewAtom);
  const setHelp = useSetAtom(helpOpenAtom);
  const [snap, setSnap] = useAtom(pitSnapAtom);
  const { attachUrl } = useAtomValue(bootAtom);
  const picker = useRef<HTMLInputElement | null>(null);
  const attached = useAtomValue(attachingAtom);
  const addFiles = useSetAtom(addFilesAtom);
  const removeFile = useSetAtom(removeAttachmentAtom);
  const tab = useRef<(() => void) | undefined>(undefined);
  const esc = useRef<(() => boolean) | undefined>(undefined);
  const hf = useAtomValue(handsFreeAtom);
  const hfKey = useAtomValue(handsFreeKeyAtom);
  const endHands = useSetAtom(endHandsFreeAtom);
  const clearHands = useSetAtom(clearHandsFreeAtom);
  const stopReading = useSetAtom(stopReadingAtom);
  const toggleMute = useSetAtom(muteHandsFreeAtom);
  const resumeHands = useSetAtom(resumeHandsFreeAtom);
  const sentTick = useAtomValue(handsFreeSentAtom);
  const handsLive = handsFreeLive(hf.state);
  const hands = handsLive;
  const [said, setSaid] = useState("");
  const wasLive = useRef(false);
  const here = useRef(false);

  const leave = () => setCmd(COMMAND_OFF);
  const typeDraft = (next: string) => {
    if (draft === "" && next === ":") setCmd({ on: true, line: "", why: "", shut: false });
    else setDraft(next);
  };
  const pick = (item: Candidate) => {
    setCmd((c) => ({ ...c, line: applyCandidate(c.line, item), why: "", shut: false }));
    input.current?.focus({ preventScroll: true });
  };
  const shutChips = () => setCmd((c) => ({ ...c, shut: true }));
  const openChips = () => setCmd((c) => ({ ...c, shut: false }));
  const run = async () => {
    if (!cmd.line.trim()) {
      leave();
      return;
    }
    const outcome = await runCommand(cmd.line);
    if (!outcome.ok) {
      setCmd((c) => ({ ...c, why: outcome.why }));
      return;
    }
    leave();
    if (outcome.done && here.current) clearNote({ key, note: outcome.done });
    if (outcome.open === "help") {
      setSnap("closed");
      setHelp(true);
    } else if (outcome.open) {
      setView(outcome.open);
      setSnap("half");
    }
  };

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      clearNote({ key, note: "" });
    };
  }, [clearNote, key]);

  useEffect(() => {
    if (handsLive && hfKey !== key) endHands("figaro");
  }, [handsLive, hfKey, key, endHands]);

  useEffect(() => () => endHands("unmount"), [endHands]);


  useEffect(() => {
    if (handsLive && link === "signedout") endHands("signed-out");
  }, [handsLive, link, endHands]);

  useEffect(() => {
    if (!sentTick) return;
    toBottom();
    setSaid("Sent.");
  }, [sentTick, toBottom]);

  useEffect(() => {
    if (hf.note) clearNote({ key: hfKey, note: hf.note });
    else if (hf.state === "asking") clearNote({ key: hfKey, note: "" });
  }, [hf.note, hf.state, hfKey, clearNote]);

  useEffect(() => {
    if (hf.state === "asking") setSaid("Hands-free starting.");
    else if (hf.state === "listening") setSaid("Hands-free listening.");
    else if (hf.state === "speaking") setSaid("Reading the reply.");
    else if (hf.state === "muted") setSaid("Hands-free muted.");
    else if (wasLive.current) setSaid("Hands-free off.");
    const left = wasLive.current && !handsFreeLive(hf.state);
    wasLive.current = handsFreeLive(hf.state);
    if (left && (!document.activeElement || document.activeElement === document.body) && !window.matchMedia?.("(pointer: coarse)").matches) {
      input.current?.focus({ preventScroll: true });
    }
  }, [hf.state]);

  const voice = (
    <p className="fw-hands-said" role="status" aria-live="polite">
      {said}
    </p>
  );

  if (link === "signedout") return <SignedOut />;

  if (hands) {
    return (
      <>
      {voice}
      {hf.awaiting && hfKey === key && <HandsFreeReplies attended={attended} awaiting={hf.awaiting} after={hf.replyAfter} />}
      <ZComposer
        key="hands-free"
        className="fw-composer fw-hands-free"
        label="Hands-free transcript"
        value={hf.preview}
        onChange={() => {}}
        onSubmit={() => {}}
        readOnly
        noSend
        mode="hands-free"
        attach={hf.state === "speaking"
          ? { glyph: glyphs.dead, label: "Stop reading", title: "Stop reading the reply and listen again", onClick: () => stopReading() }
          : { glyph: glyphs.dead, label: "Clear", title: "Drop these words and keep listening", disabled: hf.state !== "listening" || !hf.preview, onClick: () => clearHands() }}
        hints={
          <div className="fw-hands-bar">
            <Pill glyph={voiceGlyph || glyphs.send} label={hf.state === "muted" ? "Unmute" : "Mute"} title={hf.state === "muted" ? "Listen again" : "Stop listening; nothing is recorded"} pressed={hf.state === "muted"} disabled={hf.state === "asking"} onClick={() => toggleMute()} className="fw-hands-mute" />
            {hf.needsTap && (
              <Pill glyph={glyphs.send} label="Start audio" title="The browser is holding the microphone and the reply until you tap" onClick={() => resumeHands()} className="fw-hands-resume">
                Tap to start audio
              </Pill>
            )}
            {hf.sending ? (
              <p className="fw-hands-rule" data-sending="">Sending</p>
            ) : hf.stop ? (
              <p className="fw-hands-rule" data-source={hf.stop.source}>
                Sends when: <Plain text={hf.stop.text} />
                {hf.stop.source === "default" && <span className="fw-hands-how"> (default; set yours with figaro set system.handsfree.stop)</span>}
              </p>
            ) : null}
          </div>
        }
        placeholder={hf.needsTap ? "Tap Start audio to begin" : hf.state === "asking" ? "Starting hands-free" : hf.state === "speaking" ? "Paused while reading" : hf.state === "muted" ? "Muted" : "Listening"}
        sendLabel="Send"
        sendGlyph={glyphs.send}
        command={{ glyph: voiceGlyph || glyphs.send, label: "Stop hands-free", title: "Stop hands-free", pressed: true, onClick: () => endHands("stop") }}
        running={running}
        inputRef={input}
      />
      </>
    );
  }

  return (
    <>
    {voice}
    {snap === "closed" && <UnsentHere />}
    {snap === "closed" && <QueuePile />}
    <ZComposer
      className="fw-composer"
      label={cmd.on ? "Command" : "Message"}
      value={cmd.on ? cmd.line : draft}
      onChange={cmd.on ? (line) => setCmd((c) => ({ ...c, line, why: "", shut: false })) : typeDraft}
      onSubmit={async () => {
        if (cmd.on) await run();
        else if (await send()) toBottom();
      }}
      placeholder={cmd.on ? "fork :12, new, set mantra x, ls, help" : running ? "Steer figaro" : "Message"}
      sendLabel={cmd.on ? "Run" : running ? "Steer" : "Send"}
      sendGlyph={cmd.on || !running ? glyphs.send : glyphs.steering}
      mode={cmd.on ? "command" : undefined}
      {...(cmd.on ? { prompt: ":", enterRuns: true, onEscape: () => {
            if (!esc.current?.()) leave();
          }, onTab: () => tab.current?.() } : {})}
      hints={cmd.on ? <CommandHints line={cmd.line} why={cmd.why} shut={cmd.shut} onPick={pick} onShut={shutChips} onOpen={openChips} tab={tab} esc={esc} /> : undefined}
      attach={cmd.on || attachUrl === "" ? undefined : { glyph: attachGlyph, label: "Attach", title: !live ? "Not connected." : attached.items.length >= MAX_FILES ? "At most " + MAX_FILES + " attachments." : "Attach photos or a PDF", disabled: !live || attached.items.length >= MAX_FILES, onClick: () => picker.current?.click() }}
      tray={
        cmd.on ? undefined : (
          <Tray
            items={attached.items.map((a) => ({ key: a.key, name: a.name, kind: kindWord(a.kind), size: a.bytes ? bytes(a.bytes) : "", status: a.status, error: a.error }))}
            onRemove={(item) => removeFile({ key, item })}
          />
        )
      }
      command={{ glyph: glyphs["pit.command"], label: "Command", title: "Command mode", pressed: cmd.on, onClick: () => {
          if (cmd.on) leave();
          else setCmd({ on: true, line: "", why: "", shut: false });
          input.current?.focus({ preventScroll: true });
        } }}
      sendDisabled={cmd.on ? !cmd.line.trim() : comp.sending || attached.uploading}
      running={running}
      focusTick={focusTick}
      inputRef={input}
    />
    <input
      ref={picker}
      type="file"
      className="fw-picker"
      accept={ACCEPT}
      multiple
      hidden
      tabIndex={-1}
      aria-label="Attachment files"
      onChange={(ev) => {
        addFiles(Array.from(ev.target.files ?? []));
        ev.target.value = "";
        input.current?.focus({ preventScroll: true });
      }}
    />
    </>
  );
});
