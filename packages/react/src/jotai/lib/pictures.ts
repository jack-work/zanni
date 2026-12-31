import type { Picture } from "../../index";

const FILE_BASE = "file/";

export function pictureSrc(base: string, aria: string, p: Picture, size?: number): string {
  if (p.file) return FILE_BASE + p.file.path + (size ? "?size=" + size : "");
  const asked = new URLSearchParams();
  if (p.call) asked.set("call", p.call);
  if (size) asked.set("size", String(size));
  const query = asked.toString();
  const path = [base, encodeURIComponent(aria), p.lt, p.n].join("/");
  return query ? path + "?" + query : path;
}
