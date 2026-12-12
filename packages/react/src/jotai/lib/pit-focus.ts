export function focusViewStart(coarse: boolean): void {
  const body = document.querySelector<HTMLElement>(".fw-pit .zr-pit-body");
  const wanted = body?.querySelector<HTMLElement>("[data-autofocus]");
  const typing = coarse && wanted?.matches("input, textarea");
  ((typing ? undefined : wanted) ?? body?.querySelector<HTMLElement>(coarse ? "button:not(:disabled)" : "button:not(:disabled), input:not([data-skip-autofocus]), textarea"))?.focus({ preventScroll: true });
}
