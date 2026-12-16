import { renderSite } from "../../../bin/tree-site.mjs";
import type { TreeView } from "./auth";

export function paintFamily(
  view: TreeView,
  doc: unknown,
  title: string | null,
  livingDetail: boolean,
  fresh = false,
) {
  const site = renderSite(doc, { asOf: new Date().getFullYear(), livingDetail, title });
  const parsed = new DOMParser().parseFromString(site.body, "text/html");
  view.repaint(
    { title: site.title, ...site.map, collections: site.collections },
    [...(parsed.querySelector(".cards")?.children ?? [])],
    parsed.querySelector(".tree-sub")?.textContent ?? "",
    fresh,
  );
  return site;
}
