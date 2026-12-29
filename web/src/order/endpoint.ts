import { AriaClient } from "figaro-forms/aria";
import { webSocketDial } from "figaro-forms";
import { endpointUrl, edgeSession, sessionProbe } from "figaro-forms/auth";

export function liveEndpoint(host: HTMLElement): AriaClient {
  return new AriaClient({
    dial: webSocketDial({
      url: () => endpointUrl(host.getAttribute("data-endpoint") || "rpc"),
      credential: edgeSession(),
    }),
    pageBytes: 24000,
    sessionRefused: sessionProbe(() => location.href.split("#")[0]!),
  });
}
