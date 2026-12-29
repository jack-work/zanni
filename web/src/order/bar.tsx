import { useEffect, type ReactNode } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { FindBox, findAtom } from "./find";
import { boardHash } from "./board";
import { treeHash } from "./tree-route";
import { Status } from "./standing";
import { mapHrefAtom, orderHomeAtom } from "./state";
import type { Link } from "zanni-react/jotai/state/link";

export type Here = "asks" | "trees";

const TITLE: Record<Here, string> = { asks: "Asks", trees: "Trees" };

function Nav({
  here,
  to,
  page,
  children,
  field,
  count,
}: {
  here: Here;
  to: string;
  page: Here;
  children: ReactNode;
  field?: string;
  count?: number;
}) {
  return (
    <a
      className="ord-link ord-nav"
      href={to}
      aria-current={here === page ? "page" : undefined}
      data-field={field}
      data-count={count}
    >
      {children}
    </a>
  );
}

export function OrderBar({
  here,
  title,
  link,
  asks,
}: {
  here: Here;
  title: ReactNode;
  link?: Link;
  asks?: number;
}) {
  const home = useAtomValue(orderHomeAtom);
  const map = useAtomValue(mapHrefAtom);
  const clear = useSetAtom(findAtom);
  useEffect(() => {
    document.title = TITLE[here];
    clear("");
  }, [here, clear]);
  return (
    <header className="ord-bar">
      <span className="ord-mark">order</span>
      <h1 className="ord-h1">{title}</h1>
      {here !== "trees" && <FindBox />}
      <nav className="ord-navs" aria-label="Order pages">
        <Nav here={here} page="asks" to={boardHash()} field="asks-link" count={asks}>
          {"Asks" + (asks ? " " + asks : "")}
        </Nav>
        <Nav here={here} page="trees" to={home + treeHash("queue")}>
          Trees
        </Nav>
        {map && (
          <a className="ord-link ord-nav" href={map} data-field="map-link">
            Map
          </a>
        )}
      </nav>
      {link && <Status link={link} />}
    </header>
  );
}
