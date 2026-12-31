import type { PicturePlan, TreeDetail, TreeItem } from "zanni-react";
import type { Question } from "./answer";

export type FormRead =
  | { readonly look: "ready"; readonly root: Readonly<Record<string, unknown>> }
  | { readonly look: "loading" | "refused" | "gone" | "unreadable" };

export type ReadForm = (form: string) => FormRead;

export interface Voice {
  readonly name: string;
  readonly figaro?: string;
  readonly role?: string;
}

export interface Work {
  readonly ref: string;
  readonly title: string;
  readonly closed: boolean;
  readonly blocks: boolean;
  readonly broken: readonly string[];
  readonly asked?: Voice;
  readonly said?: ReadonlyMap<string, Voice>;
}

export interface Place {
  readonly form: string;
  readonly path: readonly string[];
}

export interface Drawn {
  readonly nodes: readonly TreeItem[];
  readonly details: ReadonlyMap<string, (now: number) => TreeDetail>;
  readonly questions?: ReadonlyMap<string, Question>;
  readonly spots?: ReadonlyMap<string, Place>;
  readonly works?: ReadonlyMap<string, Work>;
  readonly plan?: PicturePlan;
  readonly left: number;
  readonly nextAt: number;
}

export const FAULT: Record<Exclude<FormRead["look"], "ready">, string> = {
  loading: "being read",
  refused: "closed to you",
  gone: "not found",
  unreadable: "unreadable",
};
