import { useState, type MouseEvent } from "react";
import type { ToolItem } from "./zanni";

export interface Picture {
  readonly lt: number;
  readonly n: number;
  readonly call?: string;
  readonly name: string;
}

export interface PictureHooks {
  readonly src: (picture: Picture, size?: number) => string;
  readonly open: (pictures: readonly Picture[], at: number, from: HTMLElement) => void;
}

export const THUMB_PX = 480;

const LINE = /^\[image: image\/[a-z0-9.+-]+\](?:\n+|$)/;
const READ = /^\[Image: (.+) \(image\/[a-z0-9.+-]+, [^()]*\)\](?:\n|$)/;

export function splitPictures(
  text: string,
  lt: number | undefined,
  name = "Picture",
): { pictures: readonly Picture[]; text: string } {
  const pictures: Picture[] = [];
  let rest = text;
  if (lt === undefined) return { pictures, text };
  for (let line = LINE.exec(rest); line; line = LINE.exec(rest)) {
    pictures.push({ lt, n: pictures.length, name });
    rest = rest.slice(line[0].length);
  }
  return { pictures, text: rest };
}

export function picturesRead(item: ToolItem): readonly Picture[] {
  if (item.name !== "read" || item.status !== "ok" || !item.lt || !item.call) return [];
  const read = READ.exec(item.output);
  return read ? [{ lt: item.lt, n: 0, call: item.call, name: read[1] ?? "" }] : [];
}

function Thumb({ src, name, onOpen }: { src: string; name: string; onOpen: (ev: MouseEvent<HTMLElement>) => void }) {
  const [state, setState] = useState<"waiting" | "here" | "gone">("waiting");
  return (
    <button
      type="button"
      className="zr-thumb"
      data-state={state}
      aria-label={state === "gone" ? name + ", not here" : "Open " + name}
      disabled={state === "gone"}
      onClick={onOpen}
    >
      {state === "gone" ? (
        <span className="zr-thumb-gone">{name}</span>
      ) : (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setState("here")}
          onError={() => setState("gone")}
        />
      )}
    </button>
  );
}

export function Pictures({ hooks, pictures }: { hooks: PictureHooks | undefined; pictures: readonly Picture[] }) {
  if (!hooks || pictures.length === 0) return null;
  return (
    <div className="zr-thumbs" role="group" aria-label={pictures.length === 1 ? "Picture" : pictures.length + " pictures"}>
      {pictures.map((p, i) => (
        <figure key={i} className="zr-thumb-of">
          <Thumb src={hooks.src(p, THUMB_PX)} name={p.name} onOpen={(ev) => hooks.open(pictures, i, ev.currentTarget)} />
          {p.call && <figcaption>{p.name}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
