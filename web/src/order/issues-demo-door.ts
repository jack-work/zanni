import { AriaClient } from "figaro-forms/aria";
import { DEMO_ROOTS, DemoRunner } from "./issues-demo";

export interface DemoDoorKit {
  readonly client: AriaClient;
  readonly runner: DemoRunner;
  readonly roots: readonly string[];
}

export async function openDemoDoor(o: { paused: boolean }): Promise<DemoDoorKit> {
  const { default: mock } = (await import("../../../examples/aria-mock.js")) as unknown as { default: { create(o: object): { dial: never; setForm(id: string, root: object): void; dropForm(id: string): void } } };
  const core = mock.create({ step: 1, history: 0 });
  const client = new AriaClient({ dial: core.dial, pageBytes: 24000 });
  const runner = new DemoRunner({ setForm: (id, root) => core.setForm(id, root), dropForm: (id) => core.dropForm(id) });
  if (!o.paused) runner.play();
  return { client, runner, roots: [DEMO_ROOTS] };
}
