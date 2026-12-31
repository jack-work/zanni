export function wordsOf(host: Element) {
  const said = (name: string) => host.getAttribute("data-" + name);
  return {
    store: said("store") || "local",
    endpoint: said("endpoint") || "rpc",
    order: said("order") !== "off",
    otel: said("otel") ?? "otel",
    environment: said("environment"),
    notify: said("notify"),
    signOut: said("signout"),
    questions: said("questions"),
    answerUrl: said("answer") ?? undefined,
    audioUrl: said("audio") ?? "audio",
    sttUrl: said("stt") ?? "stt",
    attachUrl: said("attach") ?? "attach",
    pictureUrl: said("picture") ?? "picture",
    fileSite: said("file") ?? undefined,
  };
}
