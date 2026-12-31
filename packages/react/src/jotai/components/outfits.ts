import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { clientAtom } from "../state/route";

interface OutfitsReply {
  readonly default?: string;
  readonly names?: readonly string[];
  readonly outfits?: readonly { readonly name: string }[];
}

export interface Outfits {
  readonly names: readonly string[] | undefined;
  readonly byDefault: string;
  readonly error: string;
}

export function useOutfits(): Outfits {
  const client = useAtomValue(clientAtom);
  const [reply, setReply] = useState<OutfitsReply | undefined>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!client) return;
    let live = true;
    client.connection.call<OutfitsReply>("angelus.outfits", {}).then(
      (r) => live && setReply(r),
      (err: unknown) => live && setError(err instanceof Error && err.message ? err.message : "network"),
    );
    return () => {
      live = false;
    };
  }, [client]);
  return {
    names: reply && (reply.outfits?.map((o) => o.name) ?? reply.names ?? []),
    byDefault: reply?.default ?? "",
    error,
  };
}
