import fixture from "../../../tree/fixture.json";
import { httpEndpoint } from "./endpoint";
import { mockServer } from "./mock";
import type { Endpoint, TreeDoc } from "./model";

export const MOCK_EDITORS = ["ada", "cleo"];

export function pageMock(loc: Location = location): Endpoint {
  const ask = new URLSearchParams(loc.search);
  const user = ask.get("as");
  const at = (as: string | null) => {
    const url = new URL(loc.href);
    if (as) url.searchParams.set("as", as);
    else url.searchParams.delete("as");
    url.hash = "";
    return url.href;
  };
  const server = mockServer({
    doc: JSON.parse(JSON.stringify(fixture)) as TreeDoc,
    user,
    editors: MOCK_EDITORS,
    writes: ask.get("writes") !== "off",
    delay: 150,
  });
  const asked: string[] = [];
  const hold = Number(ask.get("mock-tree-delay") ?? "0");
  const fetchSeen = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(raw, loc.href).pathname;
    asked.push(path);
    if (hold > 0 && path.endsWith("/_edit/tree")) {
      await new Promise((done) => setTimeout(done, hold));
    }
    return server.fetch(input, init);
  }) as typeof fetch;
  const head = () =>
    (server.handle("GET", "/_edit/status").body as { data?: { sha?: string } }).data?.sha ?? "";
  Object.assign(globalThis, {
    treeMock: {
      rival: (path: string, body: Record<string, unknown>) => {
        server.signIn("cleo");
        const json = JSON.stringify({ ...body, base: head() });
        const wire = server.handle("POST", `/_edit/${path}`, {
          body: json,
          type: "application/json",
        });
        server.signIn(user);
        return wire.status;
      },
      signOut: () => server.signIn(null),
      asked,
    },
  });
  return httpEndpoint({
    name: "mock",
    base: "",
    login: () => at("ada"),
    logout: () => at(null),
    here: () => loc.href,
    fetch: fetchSeen,
  });
}
