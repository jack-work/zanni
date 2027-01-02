export function watchPhoneOnceLive(live: () => boolean, changed: (fn: () => void) => () => void) {
  if (!matchMedia("(pointer: coarse)").matches) return;
  let off: (() => void) | undefined;
  const look = () => {
    if (!live()) return;
    off?.();
    off = () => {};
    void import("./watch").then(({ watchPhone }) => watchPhone(), () => {});
  };
  off = changed(look);
  look();
}
