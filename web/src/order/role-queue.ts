import { useMemo } from "react";
import { useAtomValue } from "jotai";
import type { AriaClient } from "figaro-forms/aria";
import { boundFormAtom } from "figaro-forms/aria/jotai";
import { entriesOf } from "./queue";

export function useRoleQueue(client: AriaClient, formId: string) {
  const form = useAtomValue(boundFormAtom(client, formId));
  const entries = useMemo(() => entriesOf(form.root), [form.root]);
  return { form, entries };
}
