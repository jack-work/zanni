import { useAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Glyph, PitList, PitRow, warnGlyph } from "zanni-react";
import { notifyCalls, type Night, type Notify, type NotifyCalls } from "./calls";
import { can, deviceName, forget, idOf, subscribe, subscribed, type Can } from "./phone";
import { baseHere } from "./says";
import { standingAtom } from "./state";
import "./notify.css";

const WHAT = "This device rings when something waits for you, even with figaro closed.";
const REFUSED =
  "This device does not let figaro notify you. Allow it in the device's settings, " +
  "under Notifications, then come back.";
const RUNG = "Sent. It should ring within a few seconds.";

const wordsOf = (broke: unknown): string =>
  broke instanceof Error && broke.message ? broke.message : "That did not work.";

function HomeScreen() {
  return (
    <ol className="fw-notify-how">
      <li>In Safari tap the dots, Share, then Add to Home Screen.</li>
      <li>Open figaro from there, and come back to this place.</li>
    </ol>
  );
}

function ThisDevice(p: {
  on: boolean;
  able: Can;
  busy: boolean;
  onTurnOn: () => void;
  onRing: () => void;
}) {
  if (p.able === "home-screen") return <HomeScreen />;
  if (p.able === "never") return <p className="fw-note">This browser can not ring.</p>;
  if (p.able === "refused") return <p className="fw-note">{REFUSED}</p>;
  if (p.on) {
    return (
      <div className="fw-notify-act">
        <p>This device rings.</p>
        <Button data-autofocus="" disabled={p.busy} onClick={p.onRing}>
          Ring once now
        </Button>
      </div>
    );
  }
  return (
    <div className="fw-notify-act">
      <p>{WHAT}</p>
      <Button data-autofocus="" variant="accent" disabled={p.busy} onClick={p.onTurnOn}>
        Turn on
      </Button>
    </div>
  );
}

function NightTimes({ night, onNight }: { night: Night; onNight: (night: Night) => void }) {
  const typed = useRef<Partial<Night>>({});
  const save = () => {
    const next = { ...night, ...typed.current };
    typed.current = {};
    if (next.from !== night.from || next.to !== night.to) onNight(next);
  };
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => () => latest.current(), []);
  const time = (at: "from" | "to", label: string) => (
    <label className="fw-field">
      <span className="fw-field-label">{label}</span>
      <input
        key={night[at]}
        type="time"
        defaultValue={night[at]}
        onChange={(e) => {
          typed.current = { ...typed.current, [at]: e.target.value || night[at] };
        }}
        onBlur={save}
      />
    </label>
  );
  return (
    <div className="fw-notify-night">
      {time("from", "From")}
      {time("to", "To")}
    </div>
  );
}

function StandsOut({ title }: { title: string }) {
  return (
    <>
      <Glyph glyph={warnGlyph} className="fw-notify-sign" /> {title}
    </>
  );
}

const onOff = (on: boolean): string => (on ? "on" : "off");

function Settings(p: {
  state: Notify;
  own: string | undefined;
  busy: boolean;
  onChange: (change: (calls: NotifyCalls) => Promise<Notify>) => void;
  onForget: (id: string) => void;
}) {
  const { kinds, night, devices } = p.state;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sites = new Set(devices.map((d) => d.site));
  const onNight = (next: Night) => p.onChange((c) => c.choose({ night: { ...next, zone } }));
  return (
    <>
      <h3 className="fw-notify-head">What rings</h3>
      <PitList label="What rings">
        {kinds.map((k) => (
          <PitRow
            key={k.id}
            id={k.id}
            action="kind"
            label={k.stands_out ? <StandsOut title={k.title} /> : k.title}
            sub={k.say}
            meta={onOff(k.on)}
            pressed={k.on}
            disabled={p.busy}
            onClick={() => p.onChange((c) => c.choose({ kinds: { [k.id]: !k.on } }))}
          />
        ))}
        <PitRow
          action="night"
          label="Quiet at night"
          sub="What comes at night rings once in the morning."
          meta={onOff(night.on)}
          pressed={night.on}
          disabled={p.busy}
          onClick={() => onNight({ ...night, on: !night.on })}
        />
      </PitList>
      {night.on && <NightTimes night={night} onNight={onNight} />}
      {devices.length > 0 && <h3 className="fw-notify-head">Devices</h3>}
      <PitList label="Devices">
        {devices.map((d) => (
          <PitRow
            key={d.id}
            id={d.id}
            action="device"
            label={d.id === p.own ? d.name + ", this one" : d.name}
            sub={sites.size > 1 ? d.site : undefined}
            meta={onOff(d.on)}
            pressed={d.on}
            disabled={p.busy}
            onClick={() =>
              d.id === p.own && d.on ? p.onForget(d.id) : p.onChange((c) => c.turn(d.id, !d.on))
            }
          />
        ))}
      </PitList>
    </>
  );
}

export default function NotifyView() {
  const calls = useMemo(() => notifyCalls(baseHere()), []);
  const [{ state, own }, setStanding] = useAtom(standingAtom);
  const setState = useCallback(
    (next: Notify) => setStanding((was) => ({ ...was, state: next, broke: undefined })),
    [setStanding],
  );
  const setOwn = useCallback(
    (id: string | undefined) => setStanding((was) => ({ ...was, own: id })),
    [setStanding],
  );
  const [able, setAble] = useState(can);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const known = useRef(state !== undefined);

  const during = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setNote("");
    try {
      await work();
    } catch (broke) {
      setNote(wordsOf(broke));
    }
    setBusy(false);
  }, []);
  const load = useCallback(
    () =>
      during(async () => {
        const [read, id] = await Promise.all([calls.read(), subscribed()]);
        setOwn(id);
        setState(read);
      }),
    [calls, during, setOwn, setState],
  );
  useEffect(() => {
    if (!known.current) void load();
    const back = () => {
      if (document.visibilityState === "visible") setAble(can());
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);

  if (!state) {
    return (
      <>
        <p className="fw-note" role={note ? "alert" : undefined}>
          {note || "Loading."}
        </p>
        {note && <Button onClick={() => void load()}>Try again</Button>}
      </>
    );
  }
  const turnOn = () =>
    during(async () => {
      const subscription = await subscribe(state.key);
      setAble(can());
      if (subscription === "refused") return;
      const next = await calls.add(subscription, deviceName());
      setOwn(await idOf(subscription.endpoint ?? ""));
      setState(next);
    });
  const ring = () =>
    during(async () => {
      if (own) await calls.ring(own);
      setNote(RUNG);
    });
  const forgetThis = (id: string) =>
    during(async () => {
      const next = await calls.remove(id);
      await forget();
      setOwn(undefined);
      setState(next);
    });
  const rings = state.devices.some((d) => d.id === own && d.on);
  return (
    <div className="fw-notify">
      <ThisDevice
        on={rings}
        able={able}
        busy={busy}
        onTurnOn={() => void turnOn()}
        onRing={() => void ring()}
      />
      <p className="fw-note fw-notify-said" role="status">
        {note}
      </p>
      {state.devices.length > 0 && (
        <Settings
          state={state}
          own={own}
          busy={busy}
          onChange={(change) => void during(async () => setState(await change(calls)))}
          onForget={(id) => void forgetThis(id)}
        />
      )}
    </div>
  );
}
