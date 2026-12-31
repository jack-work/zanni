import { Button, LatestPill, THUMB_PX, splitPictures, glyphs, scrollEdge, scrollRoot, useTranscriptScroll, watchScroll, Plain, TranscriptContext, TurnView, shortId } from "../../index";
import { useAtomValue, useSetAtom } from "jotai";
import { ariaAtom } from "figaro-forms/aria/jotai";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import type { Picture } from "../../index";
import type { PictureViewerProps } from "./picture-viewer";
import { pictureSrc } from "../lib/pictures";
import { bootAtom } from "../state/boot";
import { useFirstFrame } from "../lib/first-frame";
import { cutOf, farCut, releaseBefore, releasesReader, runTop } from "../lib/hold";
import { labelOf } from "../lib/roster";
import { metricsLineAtom, noteAtom, seenAtom, turnsAtom } from "../state/aria";
import { forkOfAtom, pitSnapAtom, treeStateAtom } from "../state/pit";
import { routeFor } from "../lib/route";
import { rosterAtom } from "../state/roster";
import { composerAtom, forkAtom, keyOf } from "../state/composer";
import { speakingAtom } from "../state/audio";
import { useVoice } from "./use-voice";
import { linkAtom } from "../state/aria";
import type { Attended } from "../state/route";
import { Composer } from "./composer";
import { CommandHelp } from "./command-help";
import { Pit } from "./pit";
import { TurnActions } from "./turn-actions";
import { MessageTap } from "./message-tap";

const DEEP_LIMIT = 60;
const FLASH_MS = 1800;

const turnEl = (turn: number): HTMLElement | null => document.querySelector<HTMLElement>('.nodi-turn[data-turn="' + turn + '"]');
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function appears(turn: number): Promise<HTMLElement | null> {
  for (let i = 0; i < 24; i++) {
    const el = turnEl(turn);
    if (el) return el;
    await pause(25);
  }
  return null;
}

export function AriaView({ attended }: { attended: Attended }) {
  const { client, aria, turn: want } = attended;
  const snap = useAtomValue(ariaAtom(client, aria));
  const turns = useAtomValue(turnsAtom(client, aria));
  const note = useAtomValue(noteAtom(client, aria));
  const roster = useAtomValue(rosterAtom);
  useAtomValue(seenAtom(client, aria));
  const paneRef = useRef<HTMLElement | null>(null);
  const turnsRef = useRef<HTMLOListElement | null>(null);
  const olderRef = useRef<HTMLButtonElement | null>(null);
  const headRef = useRef<HTMLHeadingElement | null>(null);
  const loading = useRef(false);
  const seeking = useRef(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pageError, setPageError] = useState("");
  const [seekNote, setSeekNote] = useState("");
  const [followed, setFollowed] = useState(false);
  const [baseline, setBaseline] = useState<number | null>(null);
  const live = snap.phase === "live";
  const olderAvailable = snap.olderAvailable === true;
  const { spans, away, toEnd, latest, reveal, readerAt, shifting } = useTranscriptScroll(turns, paneRef, followed);
  useFirstFrame(followed);

  const link = useAtomValue(linkAtom);
  const fork = useSetAtom(forkAtom);
  const speaking = useAtomValue(speakingAtom);
  useVoice(attended);
  const speakingHere = speaking && speaking.aria === aria ? speaking : null;
  const forking = useAtomValue(composerAtom(keyOf(attended.store, aria))).forking;
  const row = roster.rows.find((r) => r.id === aria);
  const heading = row ? labelOf(row) : shortId(aria);

  useEffect(() => {
    if (!document.activeElement?.closest(".zr-pit-head")) headRef.current?.focus({ preventScroll: true });
  }, []);

  const loadOlder = useCallback(async (): Promise<boolean> => {
    if (loading.current) return false;
    loading.current = true;
    setLoadingOlder(true);
    setPageError("");
    try {
      return await client.peek(aria).loadOlder();
    } catch (err) {
      setPageError("Could not load earlier turns: " + (err instanceof Error ? err.message : "network"));
      throw err;
    } finally {
      loading.current = false;
      setLoadingOlder(false);
    }
  }, [client, aria]);

  const seek = useCallback(
    async (turn: number) => {
      seeking.current = true;
      setSeekNote("Finding turn " + turn + ".");
      try {
        for (let n = 0; n <= DEEP_LIMIT; n++) {
          reveal(turn);
          const el = await appears(turn);
          if (el) {
            el.setAttribute("data-flash", "");
            setTimeout(() => el.removeAttribute("data-flash"), FLASH_MS);
            setSeekNote("");
            return;
          }
          if (client.peek(aria).snapshot().olderAvailable !== true) break;
          try {
            await loadOlder();
          } catch {
            break;
          }
        }
      } finally {
        seeking.current = false;
      }
      setSeekNote("Turn " + turn + " could not be reached; showing the latest.");
      toEnd();
    },
    [client, aria, loadOlder, reveal, toEnd],
  );

  useEffect(() => {
    if (!live || followed) return;
    setFollowed(true);
    setBaseline(Math.max(-1, ...turns.map((t) => t.turn)));
    if (want) void seek(want);
    else toEnd();
  }, [live, followed, want, seek, toEnd, turns]);

  const wanted = useRef(want);
  useEffect(() => {
    if (want && want !== wanted.current && followed) void seek(want);
    wanted.current = want;
  }, [want, followed, seek]);

  useEffect(() => {
    const el = olderRef.current;
    if (!el || !followed || loadingOlder || pageError) return;
    const root = scrollRoot();
    const fill = () => {
      if (el.getBoundingClientRect().bottom > scrollEdge(root)) loadOlder().catch(() => {});
    };
    fill();
    const stop = watchScroll(root, fill);
    return stop;
  }, [followed, olderAvailable, loadOlder, loadingOlder, pageError]);

  const windowTop = spans[0]?.[0] ?? 0;
  useEffect(() => {
    if (!followed || loadingOlder || seeking.current) return;
    const stream = client.peek(aria);
    const run = runTop(stream);
    const cut = cutOf(run, farCut(turns, windowTop));
    if (!cut) return;
    const displaced = releasesReader(run, readerAt());
    shifting();
    releaseBefore(stream, cut);
    if (displaced) toEnd();
  }, [turns, windowTop, followed, loadingOlder, client, aria, toEnd, readerAt, shifting]);

  const tree = useAtomValue(treeStateAtom);
  const { pictureUrl, fileSite } = useAtomValue(bootAtom);
  const [viewed, setViewed] = useState<{ View: ComponentType<PictureViewerProps>; pictures: readonly Picture[]; from: number; thumb: HTMLElement } | null>(null);
  const srcOf = useCallback((p: Picture, size?: number) => pictureSrc(pictureUrl ?? "", aria, p, size), [pictureUrl, aria]);
  const pictures = useMemo(
    () =>
      pictureUrl
        ? {
            src: srcOf,
            ...(fileSite && { site: fileSite }),
            open: (all: readonly Picture[], from: number, thumb: HTMLElement) =>
              void import("./picture-viewer").then(
                (m) => setViewed({ View: m.default, pictures: all, from, thumb }),
                () => setSeekNote("The picture did not open. The app may have been updated: reload it."),
              ),
          }
        : undefined,
    [pictureUrl, fileSite, srcOf],
  );
  const transcript = useMemo(
    () => ({
      ...(pictures && { pictures }),
      actions: (turn: number) => <TurnActions turn={turn} />,
      nameOf: (id: string) => tree?.nodes.get(id)?.handle ?? shortId(id),
      focusMessages: true,
    }),
    [tree, pictures],
  );
  const turnsNow = useRef(turns);
  turnsNow.current = turns;
  const sourceOf = useCallback((turn: number, el: HTMLElement): string | null => {
    const t = turnsNow.current.find((m) => m.turn === turn);
    if (!t) return null;
    if (el.matches(".nodi-said")) return splitPictures(t.input?.parts[Number(el.dataset.part)]?.text ?? "", 1).text || null;
    const node = Number(el.dataset.node);
    const item = t.items.find((i) => i.kind === "prose" && i.node === node);
    return item && item.kind === "prose" ? item.text : null;
  }, []);
  const gone = link === "gone" || link === "refused";
  const pitClosed = useAtomValue(pitSnapAtom) === "closed";
  const fork_of = useAtomValue(forkOfAtom);
  const metrics = useAtomValue(metricsLineAtom(client, aria));

  return (
    <section className="fw-pane-inner">
      <div className="fw-scroll zr-scroll" data-zr-scroll="" data-testid="transcript-scroller">
        <main className="fw-main" tabIndex={-1} ref={paneRef}>
          <div className="fw-subbar">
            <a className="fw-back" href="#/">
              Arias
            </a>
            {fork_of && (
              <a className="fw-forkmark" href={routeFor(attended.store, fork_of.id)} title="The aria this one was forked from">
                {glyphs.fork + " Fork of " + fork_of.name}
              </a>
            )}
            {!gone && (
            <div className="fw-subtools">
              <Button variant="quiet" size="compact" className="fw-fork" disabled={link !== "live" || forking} onClick={() => void fork(0)}>
                Fork
              </Button>
            </div>
            )}
          </div>
          <h1 className="fw-h1" tabIndex={-1} ref={headRef}>
            <Plain text={heading} />
          </h1>
          <div className="fw-metrics">{metrics && <p className="nodi-metrics">{metrics}</p>}</div>
          {olderAvailable && (
            <Button variant="quiet" size="compact" className="fw-older" ref={olderRef} disabled={loadingOlder} onClick={() => loadOlder().catch(() => {})}>
              Earlier turns
            </Button>
          )}
          {pageError && (
            <p className="fw-note" role="status">
              {pageError}
            </p>
          )}
          <TranscriptContext value={transcript}>
            <ol ref={turnsRef} className="nodi-turns" aria-label="Transcript" data-held={turns.length}>
              {spans.flatMap(([from, to, gap], k) => [
                gap && <li key={"g" + k} data-slot={k} />,
                ...turns.slice(from, to).map((t) => <TurnView key={t.key} turn={t} speaking={speakingHere} fresh={baseline !== null && t.turn > baseline} />),
              ])}
            </ol>
          </TranscriptContext>
          <MessageTap listRef={turnsRef} hostRef={paneRef} sourceOf={sourceOf} />
          {viewed && (
            <viewed.View
              pictures={viewed.pictures}
              from={viewed.from}
              src={srcOf}
              thumb={THUMB_PX}
              onClose={() => {
                setViewed(null);
                viewed.thumb.focus({ preventScroll: true });
              }}
            />
          )}
          {note && <p className="fw-note">{note}</p>}
          {seekNote && (
            <p className="fw-note" role="status">
              {seekNote}
            </p>
          )}
        </main>
        {away && pitClosed && (
          <div className="zr-latest-dock">
            <LatestPill onClick={() => latest(turnsRef.current)} />
          </div>
        )}
      </div>
      <Pit chat head={gone ? undefined : <Composer attended={attended} toBottom={toEnd} />} />
      <CommandHelp />
    </section>
  );
}
