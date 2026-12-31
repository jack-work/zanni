import { atom, useAtomValue } from "jotai";
import { boundFormAtom, treeAtom } from "figaro-forms/aria/jotai";
import { clientAtom } from "zanni-react/jotai";
import { INDEX_NAME, waitingIn } from "./order/august";
import { formId } from "./order/charter";
import { rolesOf } from "./order/roles";
import { waitingAtom as listedAtom } from "./waits/questions";

const waitingAtom = atom((get) => {
  const client = get(clientAtom);
  if (!client || get(listedAtom)) return 0;
  const indexes = rolesOf(get(treeAtom(client))).filter((r) => r.name.startsWith(INDEX_NAME));
  const forms = indexes.map((r) => get(boundFormAtom(client, formId(r.id))));
  if (forms.some((f) => !f.ready && f.phase !== "failed" && f.phase !== "gone")) return 0;
  return forms.reduce((n, f) => n + waitingIn(f.root), 0);
});

export default function OrderCount() {
  const waiting = useAtomValue(waitingAtom);
  return waiting > 0 ? <span className="fw-order-count">{" " + waiting + " wait"}</span> : null;
}
