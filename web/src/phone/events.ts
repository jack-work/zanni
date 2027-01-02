import { nameOf, type Reading } from "./reading";

export type Values = Readonly<Record<string, string | number | boolean>>;

const LONGEST = 100;

const plain = (s: string): string => s.replace(/[^A-Za-z0-9_.:;=/+-]/g, "_").slice(0, LONGEST);

export function phoneValues(read: Readonly<Record<string, string | number | boolean | undefined>>) {
  const out: Record<string, string | number | boolean> = {};
  for (const [name, v] of Object.entries(read)) {
    if (v === undefined || v === "") continue;
    out["figchat.phone." + name] = typeof v === "string" ? plain(v) : v;
  }
  return out;
}

export function measureValues(why: string, route: string, p: Reading): Values {
  return phoneValues({
    why,
    route,
    ios: p.system,
    ios_version: p.version,
    standalone: p.standalone ?? p.modes.includes("standalone"),
    mode: p.modes.join("."),
    portrait: p.portrait,
    screen_w: p.screen.width,
    screen_h: p.screen.height,
    ratio_pct: p.screen.ratio * 100,
    inner_w: p.inner.width,
    inner_h: p.inner.height,
    client_h: p.client.height,
    view_w: p.view?.width,
    view_h: p.view?.height,
    view_top: p.view?.top,
    view_scale_pct: p.view && p.view.scale * 100,
    scroll_y: p.scroll.y,
    safe_top: p.safe.top,
    safe_right: p.safe.right,
    safe_bottom: p.safe.bottom,
    safe_left: p.safe.left,
    ...p.units,
    rest_h: p.rest,
    keyboard: p.keyboard,
    shell_top: p.shell?.top,
    shell_bottom: p.shell?.bottom,
    bar_top: p.bar?.top,
    bar_bottom: p.bar?.bottom,
    bar_pad: p.barPad,
    bar_color: p.barColor,
    composer_top: p.composer?.top,
    composer_bottom: p.composer?.bottom,
    input_bottom: p.input?.bottom,
    drawer: p.snap,
    status_style: p.statusStyle || "unset",
    edge: p.edge.verdict,
    edge_box: nameOf(p.edge.container),
    edge_hit: nameOf(p.edge.hit),
    edge_color: (p.edge.estimatedColor ?? "none").replace("#", ""),
  });
}
