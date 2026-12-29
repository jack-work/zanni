import { lazy, Suspense, useMemo, useState, useSyncExternalStore } from "react";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import type { AriaClient } from "figaro-forms/aria";
import { SignedOut } from "zanni-react/jotai/components/signed-out";
import { Button, ButtonGroup, TreeView, type TreeSource } from "zanni-react";
import { answerAt, type Answer } from "./answer";
import { augustTree, queueTree } from "./august";
import { OrderBar } from "./bar";
import { answerUrlAtom, hashAtom, linkAtom, orderClientAtom, treeRouteAtom } from "./state";
import { rolesTree } from "./roles-tree";
import { FormsSource, formsOf } from "./tree-forms";
import { treeHash } from "./tree-route";
import { STORY_STEPS, StorySource } from "./tree-story";

const STORY = "story";
const STORY_ROOT = "mill";
const EVERY = "all";
const BAR_PX = 60;

const TreePicture = lazy(() => import("./tree-picture"));

interface ShownProps {
  readonly source: TreeSource;
  readonly at: string;
  readonly root: string;
  readonly label: string;
}

function Shown({ source, at, root, label }: ShownProps) {
  const route = useAtomValue(treeRouteAtom);
  const setHash = useSetAtom(hashAtom);
  const picture = route?.picture === true;
  const go = (id: string | undefined, as = picture) => {
    window.location.hash = treeHash(at, root, id, as);
    setHash(window.location.hash);
  };
  const ways = [
    ["List", false],
    ["Picture", true],
  ] as const;
  return (
    <>
      <ButtonGroup label="Way to draw" className="ot-ways">
        {ways.map(([name, as]) => (
          <Button
            key={name}
            variant="quiet"
            size="compact"
            aria-pressed={picture === as}
            onClick={() => go(route?.node, as)}
          >
            {name}
          </Button>
        ))}
      </ButtonGroup>
      <TreeView
        source={source}
        node={route?.node}
        onNode={(id) => go(id)}
        label={label}
        topInset={BAR_PX}
        draw={
          picture
            ? (drawing) => (
                <Suspense fallback={<p className="ord-note">Drawing.</p>}>
                  <TreePicture drawing={drawing} label={label} />
                </Suspense>
              )
            : undefined
        }
      />
    </>
  );
}

function Story() {
  const [source] = useState(() => new StorySource());
  const told = useSyncExternalStore(source.subscribe, source.state);
  return (
    <>
      <div className="ot-story" data-field="made-up">
        <p className="ot-made-up">Made up, to show how a tree moves. None of this is real.</p>
        <p className="ot-says" data-step={told.step}>
          <span className="ot-step">{told.step + "/" + STORY_STEPS}</span> {told.says}
        </p>
        <Button variant="outline" size="compact" onClick={() => source.play(!told.playing)}>
          {told.playing ? "Pause" : "Play"}
        </Button>
      </div>
      <Shown source={source} at={STORY} root={STORY_ROOT} label="The mill" />
    </>
  );
}

type Kind = "august" | "questions" | "queue" | "roles";

const LABEL: Record<Kind, string> = {
  august: "Issue",
  questions: "Questions",
  queue: "Queues",
  roles: "Roles",
};

const isKind = (source: string): source is Kind => source in LABEL;

type Store = ReturnType<typeof useStore>;

function sourceOf(
  kind: Kind,
  root: string,
  client: AriaClient,
  store: Store,
  answer: Answer | undefined,
) {
  const forms = formsOf(client, store);
  if (kind === "queue") {
    const every = root === EVERY;
    const named = root.split(",").filter(Boolean);
    const roots = every ? forms.indexes : () => named;
    return new FormsSource(forms, roots, (asked, read, now, _before, opened) =>
      queueTree({ forms: asked, as: every ? "owners" : "plain" }, read, now, opened),
      answer,
    );
  }
  if (kind === "questions") {
    return new FormsSource(forms, forms.indexes, (asked, read, now, _before, opened) =>
      queueTree({ forms: asked, as: "questions" }, read, now, opened),
      answer,
    );
  }
  if (kind === "roles") {
    return new FormsSource(forms, forms.roles, (_roots, read) => rolesTree(forms.arias(), read));
  }
  return new FormsSource(forms, () => [root], (_roots, read, now, before, opened) =>
    augustTree(root, read, now, opened, new Map(before?.nodes.map((n) => [n.id, n]))),
    answer,
  );
}

const noChange = () => () => {};
const noShot = () => undefined;

function useSourceOf(kind: Kind, root: string): FormsSource | undefined {
  const client = useAtomValue(orderClientAtom);
  const store = useStore();
  const url = useAtomValue(answerUrlAtom);
  return useMemo(() => {
    const answer = url ? answerAt(url) : undefined;
    return client ? sourceOf(kind, root, client, store, answer) : undefined;
  }, [client, store, kind, root, url]);
}

function Live({ kind, root }: { kind: Kind; root: string }) {
  const client = useAtomValue(orderClientAtom);
  const link = useAtomValue(linkAtom);
  const source = useSourceOf(kind, root);
  if (!client || !source) return <p className="ord-note">There is no connection to figaro.</p>;
  if (link === "signedout") return <SignedOut client={client} />;
  return <Shown source={source} at={kind} root={root} label={LABEL[kind]} />;
}

function QuestionCount() {
  const source = useSourceOf("questions", EVERY);
  const shot = useSyncExternalStore(source?.subscribe ?? noChange, source?.snapshot ?? noShot);
  const open = shot?.nodes.filter((n) => n.state.word.startsWith("asks ")).length;
  return open ? <span className="ot-count">{" " + open}</span> : null;
}

function Kinds({ here }: { here: Kind | undefined }) {
  return (
    <nav className="ot-kinds" aria-label="Trees">
      {(["questions", "queue", "roles"] as const).map((kind) => (
        <a
          key={kind}
          className="ord-link ord-nav"
          href={treeHash(kind)}
          aria-current={kind === here ? "page" : undefined}
        >
          {LABEL[kind]}
          {kind === "questions" && here !== undefined && <QuestionCount />}
        </a>
      ))}
    </nav>
  );
}

export function TreeApp() {
  const route = useAtomValue(treeRouteAtom);
  const link = useAtomValue(linkAtom);
  const root = route?.root ?? (route?.source === "august" ? undefined : EVERY);
  const kind = route && isKind(route.source) ? route.source : undefined;
  return (
    <div className="ord" data-page="trees">
      <OrderBar here="trees" title="Trees" link={kind ? link : undefined} />
      <main className="ord-main" tabIndex={-1}>
        <Kinds here={kind} />
        {kind && root ? (
          <Live key={kind + root} kind={kind} root={root} />
        ) : route?.source === STORY ? (
          <Story />
        ) : (
          <p className="ord-note">
            There is no tree at this address. <a href={treeHash(STORY)}>Open the made-up one.</a>
          </p>
        )}
      </main>
    </div>
  );
}
