import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceBook, type Save } from "../src/comedia/places";
import type { FormRead } from "../src/order/drawn";

const A = "c0de00000001";
const B = "c0de00000002";
const LEAF = A + ">" + B;
const form = (places: object): FormRead => ({ look: "ready", root: { name: "comedia looks", places } });
const ok: Save = async () => ({ ok: true, said: "Kept." });
const rest = () => vi.advanceTimersByTimeAsync(1100);
const device = () => JSON.parse(localStorage.getItem("comedia.places")!);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("where a card stands", () => {
  it("stays on the device where the host names no address", async () => {
    const book = new PlaceBook();
    book.put(A, 1, 2);
    await rest();
    expect(new PlaceBook().shown()).toEqual({ [A]: { x: 1, y: 2 } });
    book.tidy();
    expect(device()).toEqual({});
  });

  it("goes out once, a second after the last drop, without what the server does not know", async () => {
    const save = vi.fn(ok);
    const book = new PlaceBook(save);
    book.hear("none");
    book.put(A, 1, 2);
    await vi.advanceTimersByTimeAsync(700);
    book.put(LEAF, 5, 5);
    book.put(A, 3, 4);
    await vi.advanceTimersByTimeAsync(700);
    expect(save).not.toHaveBeenCalled();
    await rest();
    expect(save.mock.calls).toEqual([[{ [A]: { x: 3, y: 4 } }]]);
    expect(book.shown()).toEqual({ [A]: { x: 3, y: 4 }, [LEAF]: { x: 5, y: 5 } });
  });

  it("keeps the card placed last as the last, after a reload and when another device moves one", async () => {
    const book = new PlaceBook(ok);
    book.hear(form({ [A]: { x: 1, y: 1 }, [B]: { x: 2, y: 2 } }));
    const last = () => Object.keys(book.shown()).at(-1);
    book.put(A, 3, 4);
    expect(last()).toBe(A);
    await rest();
    book.hear(form({ [B]: { x: 2, y: 2 }, [A]: { x: 3, y: 4 } }));
    expect([last(), Object.keys(new PlaceBook(ok).shown())]).toEqual([A, [B, A]]);
    book.hear(form({ [A]: { x: 3, y: 4 }, [B]: { x: 8, y: 8 } }));
    expect(last()).toBe(B);
  });

  it("sends a seat and a queue by their form, a short id too", async () => {
    const save = vi.fn(ok);
    const book = new PlaceBook(save);
    book.hear("none");
    const long = "c0de".repeat(8);
    const known = ["@c0de0001", "queue:@c0de0001", "@" + long, "queue:@" + long, long];
    for (const id of [...known, "c0de0001", "@c0de", "person:miller"]) book.put(id, 1, 1);
    await rest();
    expect(Object.keys(save.mock.calls[0]![0])).toEqual(known);
  });

  it("follows the form, and does not jump back between the reply and the form's news", async () => {
    const book = new PlaceBook(ok);
    book.hear(form({ [A]: { x: 1, y: 1 }, [B]: { x: "2", y: 2 } }));
    expect(book.shown()).toEqual({ [A]: { x: 1, y: 1 } });
    book.put(A, 9, 9);
    await rest();
    expect(book.shown()[A]).toEqual({ x: 9, y: 9 });
    book.hear(form({ [A]: { x: 9, y: 9 } }));
    book.hear(form({ [A]: { x: 7, y: 7 } }));
    expect(book.shown()[A]).toEqual({ x: 7, y: 7 });
    book.hear({ look: "loading" });
    expect(book.shown()[A]).toEqual({ x: 7, y: 7 });
  });

  it("loses nothing when a call fails: it says so, and the next visit sends it", async () => {
    const book = new PlaceBook(async () => ({ ok: false, said: "Away." }));
    book.hear(form({ [A]: { x: 1, y: 1 } }));
    book.put(A, 3, 4);
    await rest();
    expect([book.trouble(), book.shown()[A]]).toEqual(["Away.", { x: 3, y: 4 }]);
    const save = vi.fn(ok);
    const next = new PlaceBook(save);
    next.hear(form({ [A]: { x: 1, y: 1 } }));
    expect(next.shown()[A]).toEqual({ x: 3, y: 4 });
    await rest();
    expect(save).toHaveBeenCalledWith({ [A]: { x: 3, y: 4 } });
  });

  it("clears every place with Tidy, those of another device too", async () => {
    const save = vi.fn(ok);
    const book = new PlaceBook(save);
    book.hear(form({ [A]: { x: 1, y: 1 }, [B]: { x: 2, y: 2 } }));
    book.tidy();
    expect(book.shown()).toEqual({});
    await rest();
    expect(save).toHaveBeenCalledWith({ [A]: null, [B]: null });
  });

  it("tidies one tree and leaves the places of another alone", () => {
    const book = new PlaceBook();
    book.put(A, 1, 1);
    book.put("kin:00", 2, 2);
    book.tidy([A]);
    expect(book.shown()).toEqual({ "kin:00": { x: 2, y: 2 } });
  });

  it("brings the places of before with it once, and lets the form win over them", async () => {
    new PlaceBook().put(A, 1, 1);
    new PlaceBook().put(B, 2, 2);
    const save = vi.fn(ok);
    new PlaceBook(save).hear(form({ [A]: { x: 8, y: 8 } }));
    await rest();
    expect(save.mock.calls).toEqual([[{ [B]: { x: 2, y: 2 } }]]);
    const later = new PlaceBook(save);
    later.hear("none");
    await rest();
    expect(later.shown()).toEqual({});
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("sends at most 500 in one call", async () => {
    const save = vi.fn(ok);
    const many = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [String(i).padStart(12, "0"), { x: i, y: i }]));
    const book = new PlaceBook(save);
    book.hear(form(many));
    book.tidy();
    await rest();
    await rest();
    expect(save.mock.calls.map(([p]) => Object.keys(p).length)).toEqual([500, 1]);
  });
});
