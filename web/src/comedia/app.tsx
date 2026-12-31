import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import {
  Stage,
  TREE_NODES_MAX,
  TreeDetailPane,
  TreePicture,
  TreeStandingLine,
  nestItems,
  plural,
  trailTo,
  useCalmTree,
  type Fresh,
  type FreshRows,
  type PictureStand,
  type Places,
  type TreeItem,
  type TreeNodeData,
  type TreePictureHandle,
} from "zanni-react";
import type { JsonObject } from "figaro-forms";
import type { AriaClient } from "figaro-forms/aria";
import { SignedOut } from "zanni-react/jotai/components/signed-out";
import { answerAt, post } from "../order/answer";
import {
  answerUrlAtom,
  frameAtom,
  hashAtom,
  linkAtom,
  moveUrlAtom,
  orderClientAtom,
  personAtom,
  placeUrlAtom,
} from "../order/state";
import { Status } from "../order/standing";
import { withStrays } from "../order/august";
import { FAULT, type ReadForm } from "../order/drawn";
import { RECORD, homes } from "../order/homes";
import { FormsSource, formsOf, type Forms } from "../order/tree-forms";
import { anyRootTree, resolveRoot, slug } from "./any-root";
import { everythingTree } from "./everything";
import { Asked, chatsWith, keepList, listWith } from "./asked";
import { ActPanel } from "./act-panel";
import { keepOverLoads } from "./kept-acts";
import { unsavedOf } from "zanni-react/jotai/lib/unsaved";
import { Broke, Caught } from "./caught";
import { Broken } from "./broken";
import { Fields, issueAt, spotsOf, UnsavedNote } from "./fields";
import { KIN } from "./family";
import { KinPanel, type LastKin } from "./kin-panel";
import { Find, Hits } from "./find";
import { useHang } from "./hang";
import { PlaceBook, placesForm } from "./places";
import { dressOf, focusOn, planOf } from "./focus";
import {
  EVERYTHING,
  inFrame,
  keepView,
  keptView,
  parseAsked,
  parsePlace,
  placeHash,
  recordHash,
  type View,
} from "./route";
import { Theme } from "./theme";
import "./comedia.css";

const QUIET_MS = 1000;
const ASKS = "asks ";
const QUEUE = "queue:";

const PLACE_WORDS = {
  unsure: "No reply came.",
  away: "The machine that keeps them can not be reached now.",
  signedOut: "You are signed out.",
};

function usePlaceBook(forms: Forms, url: string): PlaceBook {
  const book = useMemo(
    () => new PlaceBook(url ? (places) => post(url, { places }, PLACE_WORDS) : undefined),
    [url],
  );
  useEffect(() => {
    if (!url) return;
    let form = "";
    let leave = () => {};
    const look = () => {
      const tree = forms.arias();
      const next = placesForm(tree);
      if (next !== form) {
        leave();
        form = next;
        leave = next ? forms.watch(next, look) : () => {};
      }
      if (form) book.hear(forms.read(form));
      else if (tree.ready) book.hear("none");
    };
    const leaveRest = forms.watchRest(look);
    const hide = () => document.visibilityState === "hidden" && void book.send();
    document.addEventListener("visibilitychange", hide);
    look();
    return () => {
      leaveRest();
      leave();
      document.removeEventListener("visibilitychange", hide);
    };
  }, [forms, url, book]);
  return book;
}

const isSeat = (n: TreeNodeData): boolean => n.id.startsWith("@");

const NO_NEWS: FreshRows = new Map();

function newsIn(
  roots: readonly TreeNodeData[],
  open: (node: TreeNodeData, depth: number) => boolean,
  fresh: FreshRows,
  before: FreshRows,
): FreshRows {
  if (fresh.size === 0) return NO_NEWS;
  const news = new Map<string, Fresh>();
  const walk = (n: TreeNodeData, depth: number): void => {
    const own = fresh.get(n.id);
    if (own) news.set(n.id, own);
    if (open(n, depth)) n.children?.forEach((k) => walk(k, depth + 1));
  };
  roots.forEach((n) => walk(n, 0));
  if (news.size === 0) return NO_NEWS;
  const same = news.size === before.size && [...news].every(([id, v]) => before.get(id) === v);
  return same ? before : news;
}

function branchOf(roots: readonly TreeNodeData[], id: string): TreeNodeData | undefined {
  for (const n of roots) {
    const hit = n.id === id ? n : branchOf(n.children ?? [], id);
    if (hit) return hit;
  }
  return undefined;
}

function idIn(items: ReadonlyMap<string, TreeItem>, named: string): string | undefined {
  if (items.has(named)) return named;
  const start = named.replace(/^@/, "").toLowerCase();
  for (const n of items.values()) {
    if (start.length >= 5 && n.id.replace(/^@/, "").startsWith(start)) return n.id;
    if (n.who === start || slug(n.title) === start) return n.id;
  }
  return undefined;
}

function Reading({ source }: { source: FormsSource }) {
  const shot = useSyncExternalStore(source.subscribe, source.snapshot);
  const { done, of } = source.progress();
  if (shot.standing !== "loading") return <>Nothing here.</>;
  return <>{of > 0 ? "Reading " + done + " of " + of : "Reading."}</>;
}

interface PaneProps {
  readonly source: FormsSource;
  readonly node: string;
  readonly word: string | undefined;
  readonly onNode: (id: string) => void;
  readonly last: LastKin | undefined;
  readonly onLast: (last: LastKin | undefined) => void;
}

function LivePane({ source, node, word, onNode, last, onLast }: PaneProps) {
  const shot = useSyncExternalStore(source.subscribe, source.snapshot);
  const client = useAtomValue(orderClientAtom);
  const store = useStore();
  const place = source.place(node);
  const own = place && { form: place.form, title: "Fields", at: () => place.path };
  const person = useAtomValue(personAtom);
  const work = source.work(node);
  const openAmong = (refs: readonly string[]) =>
    refs.flatMap((ref) => {
      const first = source.work(ref.slice(ref.indexOf("#") + 1));
      return first && !first.closed ? [first.title] : [];
    });
  const issuePath = (ref: string) => {
    const form = client && formsOf(client, store).read(ref.slice(0, ref.indexOf("#")));
    const inside = form?.look === "ready" ? issueAt(node)(form.root as JsonObject) : [];
    return inside.length > 0 ? inside : ["august"];
  };
  const kin = node.startsWith(KIN);
  const spots = client && !kin ? spotsOf(node, formsOf(client, store), work, own) : [];
  return (
    <>
      <TreeDetailPane source={source} shot={shot} node={node} onNode={onNode} note={word} />
      {work && <Broken lines={work.broken} at={() => issuePath(work.ref)} />}
      {client && work && person && (
        <ActPanel
          key={"acts " + node}
          client={client}
          form={work.ref.slice(0, work.ref.indexOf("#"))}
          at={issueAt(work.ref.slice(work.ref.indexOf("#") + 1))}
          node={node}
          person={person}
          openAmong={openAmong}
        />
      )}
      {client && !kin && <Fields key={node} client={client} node={node} spots={spots} />}
      {client && kin && place && (
        <KinPanel
          key={node}
          client={client}
          place={place}
          node={node}
          items={shot.nodes}
          me={person}
          last={last}
          onLast={onLast}
          onNode={onNode}
        />
      )}
    </>
  );
}

function Chats({ source, node, word, forms }: Pick<PaneProps, "source" | "node" | "word"> & {
  readonly forms: Forms;
}) {
  useSyncExternalStore(source.subscribe, source.snapshot);
  const frame = useAtomValue(frameAtom);
  const work = source.work(node);
  if (!frame || !work) return null;
  const voices = [word === undefined ? undefined : work.said?.get(word), work.asked];
  return chatsWith(voices, forms.arias().nodes).map(({ aria, words }) => (
    <a key={aria} className="com-btn com-to-chat" href={frame.chatOf(aria)}>
      {words}
    </a>
  ));
}

function LiveHead({ source, item }: { source: FormsSource; item: TreeItem }) {
  const shot = useSyncExternalStore(source.subscribe, source.snapshot);
  return <TreeStandingLine item={shot.nodes.find((n) => n.id === item.id) ?? item} />;
}

function Plain({ items, onPick }: { items: readonly TreeItem[]; onPick: (id: string) => void }) {
  return (
    <div className="com-plain">
      <p>Nothing is lost: everything is in this list.</p>
      <Hits items={items} onPick={onPick} />
    </div>
  );
}

const VIEWS: readonly (readonly [View, string])[] = [
  ["tree", "Tree"],
  ["focus", "Focus"],
];

const always = () => true;

const NO_FOLDS: ReadonlyMap<string, boolean> = new Map();

const FIGARO = /^[0-9a-f]{32}$/;

function useOwnHash(): string {
  const base = useAtomValue(frameAtom)?.base;
  const hash = useAtomValue(hashAtom);
  const own = useRef(hash);
  if (base === undefined || hash.startsWith(base)) own.current = hash;
  return own.current;
}

interface Left {
  readonly hash: string;
  readonly stand: PictureStand | undefined;
  readonly folds: ReadonlyMap<string, boolean>;
}

let leftAt: Left | undefined;
let leftOrder: readonly string[] = [];

const NOT_LISTED =
  "It is in no list of work any more: a closed record leaves them after some days.";
const HANG_FLIES_MS = 260;
const SEARCH_MOST_MS = 8000;

type Sides = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

const HANG_EDGE = 12;

const crosses = (a: Sides, b: Sides): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

interface Aside {
  readonly focus: string | undefined;
  readonly places: Places;
}

const treeOf = new Map<string, string>();

const NOT_ASIDE: Aside = { focus: undefined, places: {} };

function useWidth(box: { readonly current: HTMLElement | null }): number {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 0 : window.innerWidth));
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const measure = () => setWidth(Math.round(at.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(measure);
    seen.observe(at);
    return () => seen.disconnect();
  }, [box]);
  return width;
}

interface BoardProps {
  readonly source: FormsSource;
  readonly at: string;
  readonly foreign: boolean;
  readonly book: PlaceBook;
  readonly forms: Forms;
  readonly lost?: boolean;
  readonly whyNot?: (id: string) => string;
}

function World({ client }: { client: AriaClient }) {
  const store = useStore();
  const frame = useAtomValue(frameAtom);
  const setHash = useSetAtom(hashAtom);
  const own = inFrame(useOwnHash(), frame?.base);
  const place = parsePlace(own);
  const asked = useMemo(() => parseAsked(own), [own]);
  const at = place?.root ?? EVERYTHING;
  const forms = useMemo(() => formsOf(client, store), [client, store]);
  const url = useAtomValue(answerUrlAtom);
  const answer = useMemo(() => (url ? answerAt(url) : undefined), [url]);
  const placeUrl = useAtomValue(placeUrlAtom);
  const book = usePlaceBook(forms, placeUrl);
  const awaitPlaces = useCallback(
    (read: ReadForm) => {
      const form = placeUrl && placesForm(forms.arias());
      if (form) read(form);
    },
    [forms, placeUrl],
  );
  const [order] = useState(leftOrder);
  const everything = useMemo(
    () =>
      new FormsSource(
        forms,
        forms.roles,
        (_roots, read, now, before, opened) => {
          awaitPlaces(read);
          const drawn = before?.nodes.map((n) => n.id) ?? [];
          const stood = [...new Set([...order, ...drawn])];
          const drawnNow = everythingTree(forms.arias(), read, now, opened, stood);
          return withStrays(drawnNow, homes(), read, now, opened);
        },
        answer,
      ),
    [forms, answer, awaitPlaces, order],
  );
  useEffect(
    () => () => {
      const drawn = everything.snapshot().nodes.map((n) => n.id);
      leftOrder = [...new Set([...order, ...drawn])];
    },
    [everything, order],
  );
  const shot = useSyncExternalStore(everything.subscribe, everything.snapshot);
  const items = useMemo(() => new Map(shot.nodes.map((n) => [n.id, n])), [shot.nodes]);
  const foreign = at !== EVERYTHING && items.size > 0 && idIn(items, at) === undefined;
  const other = useMemo(() => {
    if (!foreign) return undefined;
    const root = resolveRoot(forms.arias(), at);
    return new FormsSource(
      forms,
      forms.roles,
      (_roots, read, now, _before, opened) => {
        awaitPlaces(read);
        return anyRootTree(forms.arias(), root, read, now, opened);
      },
      answer,
    );
  }, [forms, foreign, at, answer, awaitPlaces]);
  const named = place?.node;
  const lost =
    at === EVERYTHING &&
    named !== undefined &&
    (FIGARO.test(named) || RECORD.test(named)) &&
    shot.standing !== "loading" &&
    !items.has(named);
  const { of, done } = everything.progress();
  const [tired, setTired] = useState(false);
  const seeking =
    lost || (shot.standing !== "loading" && !!asked?.some((id) => !items.has(id)));
  useEffect(() => {
    const wanted = asked ?? (at === EVERYTHING && named && RECORD.test(named) ? [named] : []);
    for (const id of wanted) everything.open(id);
  }, [everything, asked, at, named]);
  useEffect(() => {
    if (!seeking) return;
    const clock = setTimeout(() => setTired(true), SEARCH_MOST_MS);
    return () => {
      clearTimeout(clock);
      setTired(false);
    };
  }, [seeking]);
  const seat = lost
    ? [...forms.arias().nodes.values()].find((n) => n.target === named && items.has(n.id))
    : undefined;
  const whyNot = (id: string): string => {
    const home = homes().get(id);
    const look = home ? forms.read(home).look : "gone";
    if (shot.standing === "loading" || (!tired && (done < of || look === "loading"))) return "";
    if (!home) return NOT_LISTED;
    return look === "ready"
      ? "It does not stand in its form any more."
      : "Its form is " + FAULT[look] + ".";
  };
  const missing = lost && FIGARO.test(named) && (seat !== undefined || tired || done >= of);
  useEffect(() => {
    if (!missing || named === undefined) return;
    const [root, node] = seat ? [EVERYTHING, seat.id] : [named, named];
    window.history.replaceState(null, "", placeHash(root, node, "focus", false, frame?.base));
    setHash(window.location.hash);
  }, [missing, named, seat, frame, setHash]);
  return other ? (
    <Board key={at} source={other} at={at} foreign book={book} forms={forms} />
  ) : (
    <Board
      key="everything"
      source={everything}
      at={at}
      foreign={false}
      book={book}
      forms={forms}
      lost={lost}
      whyNot={whyNot}
    />
  );
}

function Board({ source, at, foreign, book, forms, lost = false, whyNot }: BoardProps) {
  const hash = useOwnHash();
  const setHash = useSetAtom(hashAtom);
  const link = useAtomValue(linkAtom);
  const client = useAtomValue(orderClientAtom);
  const box = useRef<HTMLDivElement>(null);
  const picture = useRef<TreePictureHandle>(null);
  const kept = useSyncExternalStore(book.subscribe, book.shown);
  const trouble = useSyncExternalStore(book.subscribe, book.trouble);
  const { shot, fresh } = useCalmTree(source, box, 0, QUIET_MS);
  const { nodes, ...hang } = useHang(
    shot.nodes,
    source.work,
    useAtomValue(moveUrlAtom),
    book.forget,
  );
  const places = useMemo(() => {
    if (hang.pending === undefined || !kept[hang.pending]) return kept;
    const { [hang.pending]: _, ...rest } = kept;
    return rest;
  }, [kept, hang.pending]);
  const items = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const all = useMemo(() => nestItems(nodes), [nodes]);
  const frame = useAtomValue(frameAtom);
  const own = inFrame(hash, frame?.base);
  const place = parsePlace(own);
  const asked = useMemo(() => parseAsked(own), [own]);
  const root = at === EVERYTHING || foreign ? at : (idIn(items, at) ?? at);
  const whole = root === EVERYTHING || foreign;
  const home = foreign ? at : EVERYTHING;
  const branch = whole ? undefined : branchOf(all, root);
  const roots = useMemo(() => (branch ? [branch] : all), [branch, all]);
  const asks = useMemo(() => nodes.filter((n) => n.state.word.startsWith(ASKS)), [nodes]);
  const [back] = useState(() => (leftAt?.hash === hash ? leftAt : undefined));
  const [chosen, setChosen] = useState(back?.folds ?? NO_FOLDS);
  const leaving = useRef<Left>({ hash, stand: undefined, folds: chosen });
  leaving.current = { hash, stand: undefined, folds: chosen };
  const standing = useRef(back?.stand !== undefined);
  if (hash !== back?.hash) standing.current = false;
  useLayoutEffect(
    () => () => {
      leftAt = { ...leaving.current, stand: picture.current?.stand() };
    },
    [],
  );

  const { plan } = shot;
  const wanted = place?.view ?? keptView();
  const view: View = plan ? "tree" : wanted;
  const named = place?.node && (idIn(items, place.node) ?? place.node);
  const width = useWidth(box);
  const { pending: id, under } = hang;
  const focus = useMemo(
    () =>
      view === "focus" ? focusOn(roots, named, id && under ? { id, under } : undefined) : undefined,
    [view, roots, named, id, under],
  );
  const node = focus ? focus.node : named;
  const shows = !focus || (place?.view ? place.pane === true : named !== undefined);
  const look = useMemo(
    () => focus && { plan: planOf(focus, width), dress: dressOf(focus, width) },
    [focus, width],
  );
  const go = (to: string, at?: string, how: View = view, pane = shows) => {
    window.location.hash = placeHash(to, at, how === "focus" ? how : undefined, pane, frame?.base);
    setHash(window.location.hash);
  };
  const see = (id: string) => go(treeOf.get(id) ?? EVERYTHING, id, view, true);
  const turn = (to: View) => {
    keepView(to);
    if (to !== view || asked)
      go(
        root,
        to === "focus" ? (node ?? roots[0]?.id) : shows ? node : undefined,
        to,
        named !== undefined,
      );
  };
  const seeRecord = (id: string) => {
    window.location.hash = recordHash(id, undefined, frame?.base);
    setHash(window.location.hash);
  };
  useEffect(() => {
    if (asked && asked.length > 1) keepList({ hash, ids: asked });
  }, [asked, hash]);
  const list = useMemo(() => (named === undefined ? undefined : listWith(named)), [named]);
  const above = useMemo(() => {
    const trail = node === undefined ? [] : trailTo(items, node);
    return new Set(trail);
  }, [items, node]);
  const byDefault = useCallback(
    (n: TreeNodeData, depth: number) =>
      (n.children ?? []).some(isSeat) || (depth === 0 && (foreign || root !== EVERYTHING)),
    [root, foreign],
  );
  const open = (n: TreeNodeData, depth: number): boolean =>
    plan !== undefined || (chosen.get(n.id) ?? (above.has(n.id) || byDefault(n, depth)));
  const toggle = (n: TreeNodeData, to: boolean) => {
    setChosen((was) => new Map(was).set(n.id, to));
    if (to) source.open(n.id);
  };
  const seen = useRef<FreshRows>(NO_NEWS);
  seen.current = newsIn(roots, open, fresh, seen.current);
  const item = node === undefined ? undefined : items.get(node);
  if (item && !lost) treeOf.set(item.id, home);
  const there = item !== undefined;
  const focused = focus !== undefined;
  useEffect(() => {
    if (node === undefined || !there) return;
    if (focused) source.open(node);
    else if (!standing.current) picture.current?.show(node);
  }, [node, there, root, focused, source]);
  useEffect(() => {
    if (hang.pending === undefined || hang.under === undefined) return;
    const room = box.current?.getBoundingClientRect();
    const bar = box.current?.querySelector(".com-hang")?.getBoundingClientRect();
    if (!room || !bar) return;
    if (bar.width < room.width * 0.9) {
      const { left, right, height } = bar;
      const bottom = room.bottom - HANG_EDGE;
      const low = { left, right, bottom, top: bottom - height };
      const clock = setTimeout(() => {
        const cards = [hang.under, hang.pending].flatMap((id) => {
          const card = box.current?.querySelector(
            `.zr-tp-sheet [data-role="${CSS.escape(id ?? "")}"]`,
          );
          return card ? [card.getBoundingClientRect()] : [];
        });
        const el = box.current?.querySelector(".com-hang");
        el?.toggleAttribute(
          "data-high",
          cards.some((card) => crosses(card, low)),
        );
        picture.current?.bringOut(
          [hang.under, hang.pending].flatMap((id) => id ?? []),
          0,
        );
      }, HANG_FLIES_MS);
      return () => clearTimeout(clock);
    }
    picture.current?.bringOut([hang.under, hang.pending], bar.bottom - room.top - 8);
  }, [hang.pending, hang.under, hang.said]);
  const family = plan !== undefined;
  const ownPlaces = useMemo(
    () =>
      Object.fromEntries(Object.entries(places).filter(([id]) => id.startsWith(KIN) === family)),
    [places, family],
  );
  const [last, setLast] = useState<LastKin>();
  const [aside, setAside] = useState(NOT_ASIDE);
  if (aside.focus !== undefined && aside.focus !== focus?.node) setAside(NOT_ASIDE);
  const drawnAside = useMemo(() => {
    if (id === undefined || !aside.places[id]) return aside.places;
    const { [id]: _, ...rest } = aside.places;
    return rest;
  }, [aside, id]);
  const putAside = (one: string, x: number, y: number) =>
    setAside(({ places: { [one]: _, ...rest } }) => ({
      focus: focus?.node,
      places: { ...rest, [one]: { x, y } },
    }));
  const takeBack = (one: string) =>
    setAside(({ focus: at, places: { [one]: _, ...rest } }) => ({ focus: at, places: rest }));
  const acts: [string, () => void][] = [];
  if (item) {
    const trail = trailTo(items, item.id);
    const queue = nodes.find((n) => n.parent === item.id && n.id.startsWith(QUEUE));
    const seat = [...trail].reverse().find((id) => id.startsWith("@"));
    const form = item.id.startsWith(QUEUE) ? item.id.slice(QUEUE.length) : item.id;
    if (root !== item.id && !plan) acts.push(["Open alone", () => go(item.id, item.id)]);
    if (queue) {
      acts.push([
        "Its queue",
        () => {
          setChosen((was) => new Map(was).set(queue.id, true));
          go(root, queue.id);
        },
      ]);
    }
    if (seat && !item.id.startsWith("@")) acts.push(["Its seat", () => go(home, seat)]);
    const figaro = item.id.startsWith("@") ? forms.arias().nodes.get(item.id)?.target : item.id;
    if (frame && figaro && forms.arias().nodes.has(figaro) && FIGARO.test(figaro))
      acts.unshift(["Open its chat", () => window.location.assign(frame.chatOf(figaro))]);
    if (!plan) acts.push(["Copy id", () => void navigator.clipboard?.writeText(form)]);
  }
  const up = whole ? undefined : trailTo(items, root).at(-1);

  const bar = (
    <div className="com-bar">
      {frame && (
        <a className="com-chats" href={frame.back()} aria-label="Back to the chat">
          Chat
        </a>
      )}
      <a
        className="com-mark"
        href={placeHash(EVERYTHING, undefined, undefined, false, frame?.base)}
      >
        order
      </a>
      {root !== EVERYTHING && (
        <button
          type="button"
          className="com-btn"
          onClick={() => go(up ?? EVERYTHING, foreign ? undefined : root)}
        >
          Up
        </button>
      )}
      <Find items={nodes} onPick={(id) => go(home, id)} />
      {!plan && (
        <div className="com-views" role="group" aria-label="View">
          {VIEWS.map(([to, words]) => (
            <button
              key={to}
              type="button"
              className="com-btn"
              aria-pressed={view === to}
              onClick={() => turn(to)}
            >
              {words}
            </button>
          ))}
        </div>
      )}
      {!frame && <Theme />}
      <Status link={link} />
    </div>
  );
  const fault = source.fault();
  const shown = useRef(false);
  if (shot.standing !== "loading") shown.current = true;
  const drawn = shown.current;
  const canvas = (
    <div ref={box} className="com-canvas" data-standing={shot.standing}>
      {asked && whyNot ? (
        <Asked ids={asked} items={items} source={source} whyNot={whyNot} onPick={seeRecord} />
      ) : lost ? (
        <div className="com-note" role="status">
          {(named !== undefined && whyNot?.(named) && (
            <>
              <p>{"Record " + named + " can not be shown. " + whyNot(named)}</p>
              <button type="button" className="com-btn" onClick={() => go(EVERYTHING)}>
                See everything
              </button>
            </>
          )) ||
            "Looking for its place."}
        </div>
      ) : roots.length > 0 && drawn ? (
        <Caught
          what="The picture"
          again={roots}
          also={<Plain items={nodes} onPick={(id) => go(root, id)} />}
        >
          <TreePicture
            key={root + " " + view}
            ref={picture}
            label="Everything"
            places={focus ? drawnAside : ownPlaces}
            onPlace={focus ? putAside : book.put}
            onTidy={focus ? () => setAside(NOT_ASIDE) : () => book.tidy(Object.keys(ownPlaces))}
            plan={look ? look.plan : plan}
            dress={look?.dress}
            start={hash === back?.hash ? back.stand : undefined}
            onReturn={focus ? takeBack : book.forget}
            pending={hang.pending}
            mayHang={hang.mayHang}
            onHang={(id, under) => {
              hang.onHang?.(id, under);
              setChosen((was) => new Map(was).set(under, true));
            }}
            roots={focus ? focus.roots : roots}
            chosen={node}
            fresh={seen.current}
            open={focus ? always : open}
            onToggle={toggle}
            onChoose={(id) => go(root, id, view, focused && id === node ? !shows : shows)}
          />
        </Caught>
      ) : (
        !fault && (
          <p className="com-note">
            <Reading source={source} />
          </p>
        )
      )}
      {fault && <Broke what="The newest state" why={fault} />}
      {hang.bar}
      {client && <UnsavedNote client={client} node={item?.id ?? ""} onSee={see} />}
      {trouble && (
        <p className="com-kept" role="status">
          {"Places are kept on this device only. " + trouble}
        </p>
      )}
      {shot.left > 0 && (
        <p className="com-note">{shot.left + " more than " + TREE_NODES_MAX + " are not shown."}</p>
      )}
    </div>
  );
  const pane = item && shows && !asked && (named === undefined || item.id === named) && (
    <>
      <p className="com-acts">
        {list && (
          <a className="com-btn com-to-chat" href={list.hash}>
            {"Back to the " + list.ids.length}
          </a>
        )}
        <Chats source={source} node={item.id} word={place?.word} forms={forms} />
        {acts.map(([name, act]) => (
          <button key={name} type="button" className="com-btn" onClick={act}>
            {name}
          </button>
        ))}
      </p>
      <Caught what="These details" again={shot}>
        <LivePane
          source={source}
          node={item.id}
          word={place?.word}
          onNode={(id) => go(root, id)}
          last={last}
          onLast={setLast}
        />
      </Caught>
    </>
  );
  return (
    <Stage
      className="com"
      bar={bar}
      canvas={canvas}
      pane={pane}
      paneKey={item?.id}
      paneLabel="Details"
      paneTitle={item && <LiveHead source={source} item={item} />}
      onClosePane={() => (focus ? go(root, node, view, false) : go(root))}
      drawer={asks.length > 0 && <Hits items={asks} onPick={(id) => go(home, id)} />}
      drawerTitle={plural(asks.length, "question waits", "questions wait")}
      storage="comedia"
      framed={frame !== undefined}
    />
  );
}

export function Comedia() {
  const client = useAtomValue(orderClientAtom);
  const link = useAtomValue(linkAtom);
  useEffect(() => (client ? keepOverLoads(unsavedOf(client)) : undefined), [client]);
  if (!client) return <p className="com-note">There is no connection to figaro.</p>;
  if (link === "signedout") return <SignedOut client={client} />;
  return (
    <Caught what="Order" again={client}>
      <World client={client} />
    </Caught>
  );
}
