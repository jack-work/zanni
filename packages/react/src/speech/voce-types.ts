export interface PcmFormat {
  format: string;
  rate: number;
  bits: number;
  channels: number;
}

export interface VocePlayer {
  el: HTMLElement;
  start(format: PcmFormat): boolean;
  push(data: ArrayBuffer): boolean;
  end(audioId: string): void;
  fail(): void;
  stop(): void;
  play(): void;
  pause(): void;
  destroy(): void;
  speaking(): boolean;
  state(): string;
}

export interface VoceOptions {
  audioId: string;
  src(key: string): string;
  status(key: string): Promise<number>;
  label?: string;
  compact?: boolean;
  change?(state: string, event: string): void;
}

export interface VoceApi {
  create(doc: Document, opts: VoceOptions): VocePlayer;
  unlock(win?: Window): unknown;
  rest(win?: Window): void;
  record(win: Window, on: boolean): void;
}
