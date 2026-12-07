import { useEffect, type ReactNode } from "react";
import { useAtomValue } from "jotai";
import { boardHash } from "./board";
import { issuesHash } from "./issues-route";
import { orderHash } from "./queue";
import { Status } from "./standing";
import { orderHomeAtom } from "./state";
import type { Link } from "zanni-react/jotai/state/link";

export type Here = "orders" | "asks" | "issues";

const TITLE: Record<Here, string> = { orders: "Work orders", asks: "Asks", issues: "Issues" };

function Nav({ here, to, page, children, field, count }: { here: Here; to: string; page: Here; children: ReactNode; field?: string; count?: number }) {
  return (
    <a className="ord-link ord-nav" href={to} aria-current={here === page ? "page" : undefined} data-field={field} data-count={count}>
      {children}
    </a>
  );
}

export function OrderBar({ here, title, link, asks }: { here: Here; title: ReactNode; link: Link; asks?: number }) {
  const home = useAtomValue(orderHomeAtom);
  useEffect(() => {
    document.title = TITLE[here];
  }, [here]);
  return (
    <header className="ord-bar">
      <span className="ord-mark">order</span>
      <h1 className="ord-h1">{title}</h1>
      <nav className="ord-navs" aria-label="Order pages">
        <Nav here={here} page="orders" to={home + orderHash(undefined)}>
          Work orders
        </Nav>
        <Nav here={here} page="asks" to={boardHash()} field="asks-link" count={asks}>
          {"Asks" + (asks ? " " + asks : "")}
        </Nav>
        <Nav here={here} page="issues" to={home + issuesHash()}>
          Issues
        </Nav>
      </nav>
      <Status link={link} />
    </header>
  );
}
