import { useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";
import { outfitListAtom, loadOutfitsAtom, type Outfits } from "../state/outfits";
import { clientAtom } from "../state/route";

export function useOutfits(): Outfits {
  const client = useAtomValue(clientAtom);
  const load = useSetAtom(loadOutfitsAtom);
  useEffect(() => {
    if (client) void load();
  }, [client, load]);
  return useAtomValue(outfitListAtom);
}
