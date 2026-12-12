export interface Person {
  readonly id: string;
  readonly gen: number;
  readonly kind: string;
  readonly title: string;
  readonly mark: string;
  readonly line: string;
  readonly summary: string;
  readonly footer: string;
}

export interface Family {
  readonly title: string;
  readonly founder: string;
  readonly nodes: readonly Person[];
  readonly edges: readonly [string, string][];
  readonly couples: readonly [string, string][];
  readonly collections?: readonly Collection[];
}

export interface Collection {
  readonly title: string;
  readonly kind: string;
  readonly members: readonly string[];
}
