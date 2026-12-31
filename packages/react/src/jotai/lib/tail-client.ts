import { AriaClient, ariaMethod, type AriaFrame, type Page, type QuaOptions, type QuaResponse, type ReadRequest } from "figaro-forms/aria";
import type { ConnectionState } from "figaro-forms";

export const CATCH_UP_PAGES = 4;

const OPENING_AGE_MS = 60_000;
const OPENING_WAIT_MS = 1000;

type Read = Omit<ReadRequest, "figaro_id">;

function maybeStillOpening(page: Page, req: Read, justSent: boolean): number | undefined {
  if (page.more.after || (req.at && req.backward)) return undefined;
  const last = page.parts.at(-1);
  if (!last?.sealed || last.nodes?.length || last.from > 0 || last.clipped_head || last.clipped_tail) return undefined;
  return justSent || last.at === undefined || Math.abs(Date.now() - last.at) < OPENING_AGE_MS ? last.turn : undefined;
}

export class TailClient extends AriaClient {
  private readonly ahead = new Map<string, number>();
  private readonly sent = new Map<string, number>();

  override qua(aria: string, text: string, o?: QuaOptions): Promise<QuaResponse> {
    this.sending(aria);
    return super.qua(aria, text, o);
  }

  sending(aria: string): void {
    this.sent.set(aria, performance.now());
  }

  override async read(aria: string, req: Read = {}): Promise<Page> {
    if (req.at === undefined || req.backward) return this.readOpened(aria, req);
    const page = await this.readOpened(aria, req);
    if (!page.more.after) {
      this.ahead.delete(aria);
      return page;
    }
    const pages = (this.ahead.get(aria) ?? 0) + 1;
    if (pages < CATCH_UP_PAGES || req.at.node !== 0) {
      this.ahead.set(aria, pages);
      return page;
    }
    this.ahead.delete(aria);
    return this.readOpened(aria, { backward: true, ...(req.limit ? { limit: req.limit } : {}) });
  }

  private async readOpened(aria: string, req: Read): Promise<Page> {
    const opened = new Set<number>();
    let heard = () => {};
    const off = this.connection.on(ariaMethod.frame, (p) => {
      const frame = p as unknown as AriaFrame;
      if (frame.figaro_id !== aria) return;
      for (const part of frame.parts) if (!part.sealed) opened.add(part.turn);
      heard();
    });
    try {
      const page = await super.read(aria, req);
      const turn = maybeStillOpening(page, req, performance.now() - (this.sent.get(aria) ?? -Infinity) < OPENING_AGE_MS);
      if (turn === undefined) return page;
      if (!opened.has(turn))
        await new Promise<void>((done) => {
          const enough = setTimeout(done, OPENING_WAIT_MS);
          heard = () => {
            if (!opened.has(turn)) return;
            clearTimeout(enough);
            done();
          };
        });
      return opened.has(turn) ? await super.read(aria, req) : page;
    } finally {
      off();
    }
  }

  protected override connected(generation: number): void {
    this.ahead.clear();
    super.connected(generation);
  }

  protected override disconnected(state: ConnectionState): void {
    this.ahead.clear();
    super.disconnected(state);
  }
}
