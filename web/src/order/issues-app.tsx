import { useAtomValue } from "jotai";
import { Button } from "zanni-react";
import { SignedOut } from "zanni-react/jotai/components/signed-out";
import { IssuesPage } from "./issues-page";
import { linkAtom, orderClientAtom } from "./state";
import { OrderBar } from "./bar";

function Body() {
  const client = useAtomValue(orderClientAtom);
  const link = useAtomValue(linkAtom);
  if (!client) return <p className="ord-note">There is no connection to figaro.</p>;
  if (link === "signedout") return <SignedOut client={client} />;
  if (link === "closed") {
    return (
      <div className="ord-note" role="alert" data-field="closed">
        <p>The connection is closed.</p>
        <Button variant="outline" size="compact" onClick={() => window.location.reload()}>
          Reload
        </Button>
      </div>
    );
  }
  return <IssuesPage />;
}

export function IssuesApp() {
  const link = useAtomValue(linkAtom);
  return (
    <div className="ord" data-link={link} data-page="issues">
      <OrderBar here="issues" title="Issues" link={link} />
      <main className="ord-main" tabIndex={-1}>
        <Body />
      </main>
    </div>
  );
}
