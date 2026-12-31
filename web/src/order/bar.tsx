import { useEffect } from "react";
import { useAtomValue } from "jotai";
import { treeHash } from "./tree-route";
import { Status } from "./standing";
import { mapHrefAtom } from "./state";
import type { Link } from "zanni-react/jotai/state/link";

export function OrderBar({ link }: { link?: Link }) {
  const map = useAtomValue(mapHrefAtom);
  useEffect(() => {
    document.title = "Trees";
  }, []);
  return (
    <header className="ord-bar">
      <span className="ord-mark">order</span>
      <h1 className="ord-h1">Trees</h1>
      <nav className="ord-navs" aria-label="Order pages">
        <a className="ord-link ord-nav" href={treeHash("queue")} aria-current="page">
          Trees
        </a>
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
