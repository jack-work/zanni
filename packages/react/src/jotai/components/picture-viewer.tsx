import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Point } from "react";
import type { Picture } from "../../index";

const NEAR = 2.5;
const MOST = 6;
const TAP_PX = 10;
const TWICE_MS = 300;
const FLING_PX = 70;

interface Stand {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

const WHOLE: Stand = { scale: 1, x: 0, y: 0 };

const clamp = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

function kept(to: Stand, img: HTMLElement, room: HTMLElement): Stand {
  const scale = Math.max(1, Math.min(MOST, to.scale));
  const wide = Math.max(0, (img.offsetWidth * scale - room.clientWidth) / 2);
  const high = Math.max(0, (img.offsetHeight * scale - room.clientHeight) / 2);
  return { scale, x: clamp(to.x, wide), y: clamp(to.y, high) };
}

function around(was: Stand, scale: number, x: number, y: number): Stand {
  const by = scale / was.scale;
  return { scale, x: x - (x - was.x) * by, y: y - (y - was.y) * by };
}

function useHands(count: number, at: number, go: (to: number) => void, close: () => void) {
  const room = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const stand = useRef(WHOLE);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; far: number; pinched: boolean } | null>(null);
  const tapped = useRef({ at: 0, x: 0, y: 0 });

  const put = (to: Stand, moving = false) => {
    const el = img.current;
    if (!el || !room.current) return;
    stand.current = moving ? to : kept(to, el, room.current);
    const { scale, x, y } = stand.current;
    el.toggleAttribute("data-moving", moving);
    el.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  };
  useLayoutEffect(() => put(WHOLE), [at]);

  const fromMiddle = (x: number, y: number) => {
    const box = room.current!.getBoundingClientRect();
    return [x - box.left - box.width / 2, y - box.top - box.height / 2] as const;
  };
  const middle = () => {
    const all = [...fingers.current.values()];
    const [a, b] = [all[0]!, all[1] ?? all[0]!];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const zoomAt = (x: number, y: number, scale: number) => put(around(stand.current, scale, x, y));
  const twice = (x: number, y: number) => {
    if (stand.current.scale > 1) put(WHOLE);
    else zoomAt(...fromMiddle(x, y), NEAR);
  };

  const onPointerDown = (e: Point<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    room.current?.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const many = fingers.current.size > 1;
    if (!drag.current) drag.current = { x: 0, y: 0, far: 0, pinched: many };
    else if (many) drag.current.pinched = true;
  };
  const onPointerMove = (e: Point<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !fingers.current.has(e.pointerId)) return;
    const before = middle();
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = middle();
    const [dx, dy] = [now.x - before.x, now.y - before.y];
    d.x += dx;
    d.y += dy;
    d.far = Math.max(d.far, Math.hypot(d.x, d.y));
    const was = stand.current;
    if (fingers.current.size > 1 && before.apart > 0) {
      const scale = Math.max(0.7, Math.min(MOST, (was.scale * now.apart) / before.apart));
      const [x, y] = fromMiddle(now.x, now.y);
      const next = around(was, scale, x, y);
      put({ scale, x: next.x + dx, y: next.y + dy }, true);
    } else if (was.scale > 1) put(kept({ ...was, x: was.x + dx, y: was.y + dy }, img.current!, room.current!), true);
    else if (!d.pinched) {
      const aside = Math.abs(d.x) > Math.abs(d.y);
      put({ scale: 1, x: aside && count > 1 ? d.x : 0, y: aside ? 0 : Math.max(0, d.y) }, true);
    }
  };
  const onPointerUp = (e: Point<HTMLDivElement>) => {
    const d = drag.current;
    if (!fingers.current.delete(e.pointerId) || fingers.current.size > 0 || !d) return;
    drag.current = null;
    const near = stand.current.scale > 1;
    put(stand.current.scale < 1 || (!near && !d.pinched) ? WHOLE : stand.current);
    if (e.type === "pointercancel") return;
    if (d.far <= TAP_PX && !d.pinched) {
      const last = tapped.current;
      const again = e.timeStamp - last.at < TWICE_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 3 * TAP_PX;
      tapped.current = again ? { at: 0, x: 0, y: 0 } : { at: e.timeStamp, x: e.clientX, y: e.clientY };
      if (again) twice(e.clientX, e.clientY);
      return;
    }
    if (near || d.pinched) return;
    if (d.y > FLING_PX && d.y > Math.abs(d.x)) close();
    else if (Math.abs(d.x) > FLING_PX && Math.abs(d.x) > Math.abs(d.y)) go(at + (d.x < 0 ? 1 : -1));
  };
  useEffect(() => {
    const el = room.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const was = stand.current;
      const scale = Math.max(1, Math.min(MOST, was.scale * Math.exp(-e.deltaY / 300)));
      put(around(was, scale, ...fromMiddle(e.clientX, e.clientY)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const hands = { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
  return { room, img, hands };
}

const sheet = (): boolean =>
  typeof navigator.canShare === "function" && matchMedia("(pointer: coarse)").matches;

async function save(src: string, name: string | undefined): Promise<void> {
  const reply = await fetch(src, { credentials: "same-origin" });
  if (!reply.ok) throw new Error("The picture is not here any more.");
  const blob = await reply.blob();
  const file = new File([blob], name ?? "picture." + (blob.type.split("/")[1] ?? "png"), { type: blob.type });
  if (sheet() && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const alone = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  matchMedia("(display-mode: standalone)").matches;

const HERE = "fwPicture";

export interface PictureViewerProps {
  readonly pictures: readonly Picture[];
  readonly from: number;
  readonly src: (picture: Picture, size?: number) => string;
  readonly thumb: number;
  readonly onClose: () => void;
}

export default function PictureViewer({ pictures, from, src, thumb, onClose }: PictureViewerProps) {
  const [at, setAt] = useState(from);
  const [state, setState] = useState<"waiting" | "here" | "gone">("waiting");
  const [note, setNote] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const shut = useRef<HTMLButtonElement>(null);
  const closed = useRef(onClose);
  closed.current = onClose;
  const picture = pictures[at]!;
  const close = () => window.history.back();
  const go = (to: number) => {
    if (to < 0 || to >= pictures.length || to === at) return;
    setState("waiting");
    setNote("");
    setAt(to);
  };
  const { room, img, hands } = useHands(pictures.length, at, go, close);
  useEffect(() => {
    dialog.current?.showModal();
    shut.current?.focus();
    window.history.pushState({ ...window.history.state, [HERE]: true }, "");
    const back = () => closed.current();
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  const many = pictures.length > 1;
  const saved = () =>
    save(src(picture), picture.call || picture.file ? picture.name : undefined).catch((e: unknown) => {
      if ((e as Error).name !== "AbortError") setNote("It could not be saved.");
    });
  return (
    <dialog
      ref={dialog}
      className="zr-viewer"
      aria-label={picture.name}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "ArrowRight") go(at + 1);
        if (e.key === "ArrowLeft") go(at - 1);
      }}
    >
      <header className="zr-viewer-head">
        <button ref={shut} type="button" className="zr-viewer-key" aria-label="Close the picture" onClick={close}>
          ×
        </button>
        <span className="zr-viewer-words">{picture.name}</span>
        <span className="zr-viewer-note" role="status">
          {note}
        </span>
      </header>
      <div ref={room} className="zr-viewer-room" data-state={state} {...hands}>
        <img
          key={at}
          ref={img}
          src={src(picture)}
          alt={picture.name}
          draggable={false}
          onLoad={() => setState("here")}
          onError={() => setState("gone")}
        />
        {state === "waiting" && <img className="zr-viewer-small" src={src(picture, thumb)} alt="" />}
        {state === "gone" && <p className="zr-viewer-gone">This picture is not here any more.</p>}
      </div>
      <footer className="zr-viewer-foot">
        {many && (
          <>
            <button
              type="button"
              className="zr-viewer-key"
              aria-label="The one before"
              disabled={at === 0}
              onClick={() => go(at - 1)}
            >
              ‹
            </button>
            <span className="zr-viewer-count">{at + 1 + " of " + pictures.length}</span>
            <button
              type="button"
              className="zr-viewer-key"
              aria-label="The next one"
              disabled={at === pictures.length - 1}
              onClick={() => go(at + 1)}
            >
              ›
            </button>
          </>
        )}
        <button type="button" className="zr-viewer-do zr-viewer-save" disabled={state !== "here"} onClick={() => void saved()}>
          Save
        </button>
        {(picture.file || !alone()) && (
          <a className="zr-viewer-do" href={picture.file?.href ?? src(picture)} target="_blank" rel="noreferrer">
            {picture.file ? "Open the file" : "Open in a tab"}
          </a>
        )}
      </footer>
    </dialog>
  );
}
