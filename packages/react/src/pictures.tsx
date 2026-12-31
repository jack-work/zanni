import { useState, type MouseEvent } from "react";
import { nodi, type Block, type Span, type ToolItem } from "./zanni";

export interface Picture {
  readonly lt: number;
  readonly n: number;
  readonly call?: string;
  readonly name: string;
  readonly file?: { readonly path: string; readonly href: string };
}

export interface PictureHooks {
  readonly src: (picture: Picture, size?: number) => string;
  readonly site?: string;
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

const FILE = /\/([^/]+\.(?:png|jpe?g|gif|webp))$/i;

function textsOf(block: Block): readonly string[] {
  switch (block.kind) {
    case "p":
    case "h":
    case "quote":
      return [block.text];
    case "ul":
    case "ol":
      return block.items;
    case "table":
      return [...block.head, ...block.rows.flat()];
    default:
      return [];
  }
}

const hrefsOf = (spans: readonly Span[]): string[] =>
  spans.flatMap((s) => (s.kind === "a" ? [s.href] : s.kind === "b" || s.kind === "i" ? hrefsOf(s.spans) : []));

const decoded = (name: string): string => {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
};

export function filePicture(href: string, site: string): Picture | undefined {
  if (!URL.canParse(href) || !URL.canParse(site)) return undefined;
  const at = new URL(href);
  const name = FILE.exec(at.pathname)?.[1];
  if (!name || at.origin !== new URL(site).origin || at.username || at.password) return undefined;
  return { lt: 0, n: 0, name: decoded(name), file: { path: at.pathname.slice(1), href } };
}

export function picturesLinked(block: Block, site: string | undefined): readonly Picture[] {
  if (!site) return [];
  const met = new Map<string, Picture>();
  for (const text of textsOf(block)) {
    if (!text.includes("://")) continue;
    for (const href of hrefsOf(nodi.spans(text))) {
      const picture = filePicture(href, site);
      if (picture?.file && !met.has(picture.file.path)) met.set(picture.file.path, picture);
    }
  }
  return [...met.values()];
}

const missing = new Set<string>();

function Thumb({ src, name, onOpen, onGone }: { src: string; name: string; onOpen: (ev: MouseEvent<HTMLElement>) => void; onGone?: () => void }) {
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
          onError={() => (onGone ?? (() => setState("gone")))()}
        />
      )}
    </button>
  );
}

export function Pictures({ hooks, pictures: all }: { hooks: PictureHooks | undefined; pictures: readonly Picture[] }) {
  const [, noticed] = useState(0);
  const pictures = all.filter((p) => !p.file || !missing.has(p.file.path));
  if (!hooks || pictures.length === 0) return null;
  return (
    <div className="zr-thumbs" role="group" aria-label={pictures.length === 1 ? "Picture" : pictures.length + " pictures"}>
      {pictures.map((p, i) => (
        <figure key={p.file?.path ?? i} className="zr-thumb-of">
          <Thumb
            src={hooks.src(p, THUMB_PX)}
            name={p.name}
            onOpen={(ev) => hooks.open(pictures, i, ev.currentTarget)}
            {...(p.file && {
              onGone: () => {
                missing.add(p.file!.path);
                noticed((n) => n + 1);
              },
            })}
          />
          {p.call && <figcaption>{p.name}</figcaption>}
        </figure>
      ))}
    </div>
  );
}
