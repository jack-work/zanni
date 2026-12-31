import { useAtomValue, useSetAtom } from "jotai";
import { Suspense, lazy, useEffect, useRef } from "react";
import { waitsListAtom, waitsReadAtom } from "zanni-react/jotai";
import List from "./list";
import { goneFromListAtom, listReadAtom, openQuestionAtom, waitingAtom } from "./questions";

const QuestionSheet = lazy(() => import("./sheet"));

export default function KeepWaits() {
  const waiting = useAtomValue(waitingAtom);
  const open = useAtomValue(openQuestionAtom);
  const goneFromList = useSetAtom(goneFromListAtom);
  const setList = useSetAtom(waitsListAtom);
  const read = useAtomValue(listReadAtom);
  const setRead = useSetAtom(waitsReadAtom);
  const asked = useRef(false);
  useEffect(() => {
    if (read) setRead(true);
  }, [read, setRead]);
  useEffect(() => setList({ List }), [setList]);
  useEffect(() => goneFromList(), [waiting, goneFromList]);
  if (open) asked.current = true;
  if (!asked.current) return null;
  return (
    <Suspense fallback={null}>
      <QuestionSheet />
    </Suspense>
  );
}
