import { PitList, PitRow, glyphs, useCoarsePointer } from "../../index";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { AriaRow } from "figaro-forms/aria";
import { FIND_DEBOUNCE_MS, FIND_METHOD, findParams, morePage, findQuery, findSummary, foundLabel, foundMeta, rankFound, readFindReply } from "../lib/find";
import { pitSearchingAtom, pitSnapAtom } from "../state/pit";
import { Lens } from "./signs";
import { attendedAtom, clientAtom, goAtom, storeNameAtom } from "../state/route";

interface Found {
  readonly query: string;
  readonly rows: readonly AriaRow[];
  readonly next?: string;
  readonly refused: number;
  readonly loading: boolean;
  readonly error?: string;
}

const none: Found = { query: "", rows: [], refused: 0, loading: false };

export function FigaroSearch({ lead, onVisit, children }: { lead?: ReactNode; onVisit?: () => void; children?: ReactNode }) {
  const client = useAtomValue(clientAtom);
  const store = useAtomValue(storeNameAtom);
  const attended = useAtomValue(attendedAtom);
  const go = useSetAtom(goAtom);
  const setSnap = useSetAtom(pitSnapAtom);
  const setSearching = useSetAtom(pitSearchingAtom);
  const coarse = useCoarsePointer();
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found>(none);
  const asked = useRef(0);
  const query = findQuery(text);

  useEffect(() => {
    const seq = ++asked.current;
    if (!query || !client) {
      setFound(none);
      return;
    }
    setFound((f) => ({ ...f, loading: true, error: undefined }));
    const timer = setTimeout(() => {
      client.connection.call(FIND_METHOD, findParams(query)).then(
        (raw) => {
          if (seq !== asked.current) return;
          const r = readFindReply(raw);
          setFound({ query, rows: rankFound(r.rows, query), next: r.next, refused: r.refused, loading: false });
        },
        (err: unknown) => {
          if (seq !== asked.current) return;
          setFound({ query, rows: [], refused: 0, loading: false, error: err instanceof Error ? err.message : String(err) });
        },
      );
    }, FIND_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, client]);

  const searching = query !== "";
  useLayoutEffect(() => {
    setSearching(searching);
    return () => setSearching(false);
  }, [searching, setSearching]);
  return (
    <>
      <div className="fw-top" tabIndex={-1} data-autofocus="" data-searching={searching ? "" : undefined}>
        {lead}
        <form
          className="fw-find"
          role="search"
          onSubmit={(ev) => {
            ev.preventDefault();
            const first = found.query === query && !found.loading ? found.rows[0] : undefined;
            if (first) visit(first.id);
          }}
        >
          <Lens />
          <input
            className="fw-find-input"
            data-skip-autofocus=""
            type="search"
            enterKeyHint="go"
            aria-label="Find a figaro by name, mantra or id"
            placeholder="Find"
            value={text}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(ev) => setText(ev.target.value)}
            onClick={() => {
              if (coarse) setSnap("full");
            }}
            onKeyDown={(ev) => {
              if (ev.key === "Escape" && text) {
                ev.preventDefault();
                ev.stopPropagation();
                setText("");
              }
            }}
          />
          {text && (
            <button type="button" className="fw-find-clear" aria-label="Clear the search" onClick={() => setText("")}>
              ×
            </button>
          )}
        </form>
      </div>
      {searching ? (
        <>
          <p className="fw-note fw-find-note" role="status">
            {findSummary({ query, rows: found.rows.length, more: found.next !== undefined, refused: found.refused, error: found.error, loading: found.loading })}
          </p>
          <PitList label="Found" className="fw-find-list">
            {found.rows.map((r) => (
              <PitRow
                key={r.id}
                id={r.id}
                glyph={r.state === "active" ? glyphs["state.here"] : glyphs["state.idle"]}
                label={foundLabel(r)}
                meta={foundMeta(r)}
                current={attended?.aria === r.id}
                onClick={() => visit(r.id)}
              />
            ))}
            {found.next !== undefined && !found.loading && <PitRow glyph={glyphs["pit.form"]} label="More" action="find-more" onClick={more} />}
          </PitList>
        </>
      ) : (
        children
      )}
    </>
  );

  function more() {
    const before = found.next;
    if (!client || before === undefined) return;
    const seq = ++asked.current;
    setFound((f) => ({ ...f, loading: true }));
    client.connection.call(FIND_METHOD, findParams(query, before)).then(
      (raw) => {
        if (seq !== asked.current) return;
        const r = readFindReply(raw);
        setFound((f) => ({ query, ...morePage(f, r), loading: false }));
      },
      (err: unknown) => {
        if (seq !== asked.current) return;
        setFound((f) => ({ ...f, loading: false, error: err instanceof Error ? err.message : String(err) }));
      },
    );
  }

  function visit(aria: string) {
    setText("");
    onVisit?.();
    go({ store, aria });
  }
}
