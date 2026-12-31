import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { AriaClient } from "figaro-forms/aria";
import { Sheet, TreeDetailPane } from "zanni-react";
import {
  ORDER_HASH,
  bootAtom,
  clientAtom,
  pitSnapAtom,
  routeFor,
  storeNameAtom,
} from "zanni-react/jotai";
import { treeAtom } from "figaro-forms/aria/jotai";
import { answerAt } from "../order/answer";
import { augustTree } from "../order/august";
import { sameId } from "../order/charter";
import { rolesOf } from "../order/roles";
import { keepHomes } from "../order/homes";
import { FormsSource, formsOf } from "../order/tree-forms";
import { answeredAtom, openQuestionAtom, type Waiting } from "./questions";
import "./waits.css";

const FIGARO = /^[0-9a-f]{32}$/;

const placeOf = (node: string): string =>
  [ORDER_HASH, "local", "all", encodeURIComponent(node), "focus", "open"].join("/");

export default function QuestionSheet() {
  const client = useAtomValue(clientAtom);
  const [question, setQuestion] = useAtom(openQuestionAtom);
  const who = question?.who;
  const close = () => setQuestion(undefined);
  const setSnap = useSetAtom(pitSnapAtom);
  const leave = () => {
    close();
    setSnap("closed");
  };
  return (
    <Sheet
      open={question !== undefined && client !== null}
      onClose={close}
      className="fw-sheet wait-sheet"
      scrimClassName="wait-scrim"
      label="A question for you"
      title={who ? who + " asks" : "A question for you"}
    >
      {question && client && (
        <Question key={question.id} client={client} question={question} onGone={leave} />
      )}
    </Sheet>
  );
}

interface QuestionProps {
  readonly client: AriaClient;
  readonly question: Waiting;
  readonly onGone: () => void;
}

function Question({ client, question, onGone }: QuestionProps) {
  const { id, form } = question;
  const store = useStore();
  const url = useAtomValue(bootAtom).waits?.answerUrl;
  const answered = useSetAtom(answeredAtom);
  const source = useMemo(() => {
    const answer = url ? answerAt(url) : undefined;
    return new FormsSource(
      formsOf(client, store),
      () => [form],
      (_roots, read, now, _before, opened) => augustTree(form, read, now, opened),
      answer &&
        (async (asked, input) => {
          const outcome = await answer(asked, input);
          if (outcome.ok) answered(id);
          return outcome;
        }),
    );
  }, [client, store, url, form, id, answered]);
  const shot = useSyncExternalStore(source.subscribe, source.snapshot);
  useEffect(() => keepHomes([[id, form]]), [id, form]);
  const there = shot.nodes.some((n) => n.id === id);
  const go = (node: string) => {
    onGone();
    window.location.hash = placeOf(node);
  };
  if (!there && shot.standing === "loading") return <p className="fw-note">Reading.</p>;
  return (
    <div className="wait-question">
      {there ? (
        <TreeDetailPane source={source} shot={shot} node={id} onNode={go} />
      ) : (
        <p className="fw-note" role="alert">
          {"This question can not be read now: " + question.title}
        </p>
      )}
      {question.broken.map((line) => (
        <p key={line} className="fw-note">
          {line}
        </p>
      ))}
      <nav className="wait-ways" aria-label="Where it belongs">
        {question.role && (
          <HolderChat
            client={client}
            role={question.role}
            who={question.who}
            onGone={onGone}
          />
        )}
        {question.figaro && (
          <ChatWay aria={question.figaro} onGone={onGone}>
            {"The chat of " + question.who}
          </ChatWay>
        )}
        <About about={question.about} onGone={onGone} />
        <a href={placeOf(id)} onClick={onGone}>
          Its place in Order
        </a>
      </nav>
    </div>
  );
}

interface ChatWayProps {
  readonly aria: string;
  readonly onGone: () => void;
  readonly children: ReactNode;
}

function ChatWay({ aria, onGone, children }: ChatWayProps) {
  const name = useAtomValue(storeNameAtom);
  return (
    <a href={routeFor(name, aria)} onClick={onGone}>
      {children}
    </a>
  );
}

interface HolderChatProps {
  readonly client: AriaClient;
  readonly role: string;
  readonly who: string;
  readonly onGone: () => void;
}

function HolderChat({ client, role, who, onGone }: HolderChatProps) {
  const tree = useAtomValue(treeAtom(client));
  const holder = rolesOf(tree).find((r) => sameId(r.id, role))?.holder?.id ?? "";
  if (!FIGARO.test(holder)) return null;
  return (
    <ChatWay aria={holder} onGone={onGone}>
      {"The chat of " + who}
    </ChatWay>
  );
}

function About({ about, onGone }: { about: string | undefined; onGone: () => void }) {
  if (!about) return null;
  if (FIGARO.test(about)) {
    return (
      <ChatWay aria={about} onGone={onGone}>
        The chat it is about
      </ChatWay>
    );
  }
  return (
    <a href={placeOf(about.slice(about.indexOf("#") + 1))} onClick={onGone}>
      What it is about
    </a>
  );
}
