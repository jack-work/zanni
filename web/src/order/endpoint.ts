import { AriaClient } from "figaro-forms/aria";
import { webSocketDial } from "figaro-forms";
import { endpointUrl, edgeSession, sessionProbe } from "figaro-forms/auth";
import { PatientSocket, hurryWhenBack } from "../line";

export function liveEndpoint(host: HTMLElement): AriaClient {
  const options = {
    dial: webSocketDial({
      url: () => endpointUrl(host.getAttribute("data-endpoint") || "rpc"),
      credential: edgeSession(),
      WebSocket: PatientSocket,
    }),
    pageBytes: 24000,
    replica: { conflicts: "refuse" as const },
    sessionRefused: sessionProbe(() => location.href.split("#")[0]!),
  };
  const client = new AriaClient(options);
  hurryWhenBack(client);
  return client;
}
