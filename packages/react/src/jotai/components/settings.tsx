import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Suspense, useState, type ReactNode } from "react";
import { PitList, PitRow, bellGlyph, glyphs } from "../../index";
import { PHASE_WORDS } from "../lib/roster";
import { linkAtom } from "../state/aria";
import { toggleVoiceAtom, voiceAtom } from "../state/audio";
import { bootAtom, notifyHereAtom } from "../state/boot";
import { newOutfitAtom } from "../state/new-figaro";
import { useOutfits } from "./outfits";
import { HalfMoon, Phone } from "./signs";

type GroupId = "notify" | "voice" | "look" | "new" | "device";

interface Group {
  readonly id: GroupId;
  readonly glyph: ReactNode;
  readonly label: string;
  readonly says: ReactNode;
  readonly body: () => ReactNode;
}

const onOff = (on: boolean): string => (on ? "on" : "off");

function VoiceSettings() {
  const voice = useAtomValue(voiceAtom);
  const toggle = useSetAtom(toggleVoiceAtom);
  return (
    <PitList label="Voice">
      <PitRow label="Read replies aloud" sub="Until you close fig." meta={onOff(voice)} action="voice" pressed={voice} onClick={() => toggle()} />
    </PitList>
  );
}

function NewChatSettings() {
  const [kept, keep] = useAtom(newOutfitAtom);
  const { names, byDefault, error } = useOutfits();
  if (!names) return <p className="fw-note">{error ? "No outfit list: " + error : "Loading the outfits."}</p>;
  const gone = kept && !names.includes(kept) ? [kept] : [];
  return (
    <PitList label="Outfit for new chats">
      <PitRow label="Default" meta={byDefault} action="new-outfit" id="" current={!kept} onClick={() => keep("")} />
      {[...gone, ...names].map((n) => (
        <PitRow key={n} label={n} meta={gone.includes(n) ? "gone" : ""} action="new-outfit" id={n} current={kept === n} onClick={() => keep(n)} />
      ))}
    </PitList>
  );
}

function DeviceSettings({ signOut }: { signOut: string | undefined }) {
  return (
    <PitList label="This device">
      <PitRow label="Reload fig" sub="Takes the newest version." action="reload" onClick={() => window.location.reload()} />
      {signOut && <PitRow label="Sign out" sub="On this device, of every site here." action="sign-out" onClick={() => window.location.assign(signOut)} />}
    </PitList>
  );
}

function useGroups(): Group[] {
  const { notify, look, signOut, audioUrl } = useAtomValue(bootAtom);
  const known = useAtomValue(notifyHereAtom);
  const [rings] = useState(known);
  const voice = useAtomValue(voiceAtom);
  const outfit = useAtomValue(newOutfitAtom);
  const link = useAtomValue(linkAtom);
  return [
    ...(notify && rings ? [{ id: "notify" as const, glyph: bellGlyph, label: "Notifications", says: <notify.Says />, body: () => <notify.View /> }] : []),
    ...(audioUrl ? [{ id: "voice" as const, glyph: glyphs["audio.play"], label: "Voice", says: voice ? "Replies are read aloud" : "Replies stay silent", body: () => <VoiceSettings /> }] : []),
    ...(look ? [{ id: "look" as const, glyph: <HalfMoon />, label: "Looks", says: <look.Says />, body: () => <look.View /> }] : []),
    { id: "new", glyph: glyphs.composer, label: "New chats", says: outfit ? "In the outfit " + outfit : "In the default outfit", body: () => <NewChatSettings /> },
    { id: "device", glyph: <Phone />, label: "This device", says: link === "live" ? "Signed in and connected" : PHASE_WORDS[link] || "Not connected", body: () => <DeviceSettings signOut={signOut} /> },
  ];
}

export function SettingsView() {
  const [open, setOpen] = useState<GroupId | undefined>();
  const groups = useGroups();
  return (
    <PitList label="Settings" className="fw-set">
      {groups.map((g) => (
        <PitRow
          key={g.id}
          id={g.id}
          action="setting"
          glyph={g.glyph}
          label={g.label}
          sub={<Suspense fallback="…">{g.says}</Suspense>}
          expanded={open === g.id}
          detail={
            <div className="fw-set-body" role="group" aria-label={g.label}>
              <Suspense fallback={<p className="fw-note">Loading.</p>}>{g.body()}</Suspense>
            </div>
          }
          onClick={() => setOpen(open === g.id ? undefined : g.id)}
        />
      ))}
    </PitList>
  );
}
