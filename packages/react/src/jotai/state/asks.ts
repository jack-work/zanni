import { atom } from "jotai";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import { clientAtom } from "./route";

export const ASKS_FORM = "@figchat-orders";

export const asksStateAtom = atom((get) => {
  const client = get(clientAtom);
  return client ? get(boundFormAtom(client, ASKS_FORM)) : undefined;
});
