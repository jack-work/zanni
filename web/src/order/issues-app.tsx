import { useAtomValue } from "jotai";
import { Button } from "zanni-react";
import { SignedOut } from "zanni-react/jotai/components/signed-out";
import { PHASE_WORDS } from "zanni-react/jotai/lib/roster";
import { IssuesPage } from "./issues-page";
import { linkAtom, orderClientAtom } from "./state";
import { orderHash } from "./queue";

function Body() {
  const client = useAtomValue(orderClientAtom);
  const link = useAtomValue(linkAtom);
  if (!client) return <p className="ord-note">No door to figaro.</p>;
  if (link === "signedout") return <SignedOut client={client} />;
  if (link === "closed")
    return (
      <div className="ord-note" role="alert" data-field="closed">
        <p>The connection is closed.</p>
        <Button variant="outline" size="compact" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  return <IssuesPage />;
}

export function IssuesApp() {
  const link = useAtomValue(linkAtom);
  return (
    <div className="ord" data-link={link} data-page="issues">
      <header className="ord-bar">
        <span className="ord-mark">order</span>
        <h1 className="ord-h1">Issues</h1>
        <a className="ord-link ord-nav" href={orderHash(undefined)}>
          Work orders
        </a>
        <span className="ord-status" data-field="link" data-link={link}>
          {PHASE_WORDS[link] || link}
        </span>
      </header>
      <main className="ord-main" tabIndex={-1}>
        <Body />
      </main>
    </div>
  );
}
