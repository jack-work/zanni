import { atom, useAtomValue } from "jotai";
import { boundFormAtom, treeAtom } from "figaro-forms/aria/jotai";
import { clientAtom } from "zanni-react/jotai";
import { INDEX_NAME, waitingIn } from "./order/august";
import { formId } from "./order/charter";
import { rolesOf } from "./order/roles";

const waitingAtom = atom((get) => {
  const client = get(clientAtom);
  if (!client) return 0;
  const indexes = rolesOf(get(treeAtom(client))).filter((r) => r.name.startsWith(INDEX_NAME));
  return indexes.reduce((n, r) => n + waitingIn(get(boundFormAtom(client, formId(r.id))).root), 0);
});

export default function OrderCount() {
  const waiting = useAtomValue(waitingAtom);
  return waiting > 0 ? <span className="fw-order-count">{" " + waiting}</span> : null;
}
