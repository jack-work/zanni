import fixture from "../../../tree/fixture.json";
import { httpDoor } from "./door";
import { mockServer } from "./mock";
import type { Door, TreeDoc } from "./model";

export const MOCK_EDITORS = ["ada"];

export function pageMock(loc: Location = location): Door {
  const user = new URLSearchParams(loc.search).get("as");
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
    delay: 150,
  });
  return httpDoor({
    name: "mock",
    base: "",
    login: () => at("ada"),
    logout: () => at(null),
    here: () => loc.href,
    fetch: server.fetch,
  });
}
