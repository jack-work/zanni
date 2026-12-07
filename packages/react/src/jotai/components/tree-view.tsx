import { Tree, glyphs, type TreeNodeData } from "../../index";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffect, useMemo, useRef, useState } from "react";
import { OlderArias } from "./older";
import { ancestorsOf, formNodes, killLine, topologyNodes } from "../lib/topology";
import { pitSnapAtom, topologyFormsAtom, treeStateAtom } from "../state/pit";
import { attendedAtom, clientAtom, goAtom, storeNameAtom } from "../state/route";
import { ARM_MS } from "../lib/status";

export function TopologyTree({ onVisit, autoFocus, className }: { onVisit?: () => void; autoFocus?: boolean; className?: string }) {
  const tree = useAtomValue(treeStateAtom);
  const forms = useAtomValue(topologyFormsAtom);
  const attended = useAtomValue(attendedAtom);
  const client = useAtomValue(clientAtom);
  const store = useAtomValue(storeNameAtom);
  const go = useSetAtom(goAtom);
  const [snap, setSnap] = useAtom(pitSnapAtom);
  const last = useRef<string | undefined>(undefined);
  if (attended) last.current = attended.aria;
  const here = attended?.aria ?? last.current;
  const [note, setNote] = useState("");
  const armed = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  useEffect(() => () => clearTimeout(armed.current?.timer), []);
  const roots = useMemo(() => (tree ? topologyNodes(tree, here, forms) : []), [tree, here, forms]);
  const open = useMemo(() => {
    const chain = tree ? ancestorsOf(tree, here) : new Set<string>();
    if (here) chain.add(here);
    return chain;
  }, [tree, here]);
  const defaultOpen = useMemo(() => (id: string) => id.startsWith("@") || open.has(id), [open]);
  if (!tree) return <p className="fw-note">No such store.</p>;

  const attend = (id: string) => {
    const role = tree.nodes.get(id);
    const aria = role?.kind === "role" ? role.target : id.startsWith("@") ? undefined : id;
    if (!aria) return;
    onVisit?.();
    go({ store, aria });
  };

  const kill = (id: string, now: boolean) => {
    const node = tree.nodes.get(id);
    if (!node || !client) return;
    const name = killLine(tree, id);
    if (node.kind === "role") {
      setNote((node.handle ?? node.label) + " is a role; kill the aria it points at.");
      return;
    }
    if (now || armed.current?.id === id) {
      clearTimeout(armed.current?.timer);
      armed.current = null;
      setNote("");
      client.connection.call("figaro.kill", { figaro_id: id }).then(
        () => setNote("Killed " + name + "."),
        (err: unknown) => setNote("Not killed: " + (err instanceof Error && err.message ? err.message : "network")),
      );
      return;
    }
    clearTimeout(armed.current?.timer);
    armed.current = { id, timer: setTimeout(() => ((armed.current = null), setNote("")), ARM_MS) };
    setNote("press x again to kill " + name);
  };

  const status = tree.error && roots.length === 0 ? "No arias to show here." : !tree.ready && roots.length === 0 ? "Loading the topology." : roots.length === 0 ? "No arias." : "";
  return (
    <>
      {(note || status) && (
        <p className="fw-note fw-topology-note" role="status">
          {note || status}
        </p>
      )}
      <Tree
        className={["fw-topology", className].filter(Boolean).join(" ")}
        label="Topology"
        testid="topology"
        roots={roots}
        mark={glyphs.select}
        current={here}
        defaultOpen={defaultOpen}
        autoFocus={autoFocus}
        keys={{ x: (id) => kill(id, false), X: (id) => kill(id, true), a: attend, q: () => setSnap("closed"), F: () => setSnap(snap === "full" ? "half" : "full") }}
        onActivate={attend}
      />
      <OlderArias shown={new Set(tree.nodes.keys())} more={tree.more} onVisit={onVisit} />
    </>
  );
}

export function FormTree({ root, autoFocus, className, onEdit }: { root: unknown; autoFocus?: boolean; className?: string; onEdit?: (path: string) => void }) {
  const nodes: TreeNodeData[] = useMemo(() => formNodes(root), [root]);
  return <Tree className={["fw-formtree", className].filter(Boolean).join(" ")} label="Bound form" testid="form" roots={nodes} mark={glyphs["pit.form.mark"]} autoFocus={autoFocus} onEdit={onEdit} />;
}
