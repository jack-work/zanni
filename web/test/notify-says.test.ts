import { describe, expect, it } from "vitest";
import { standingWords } from "../src/notify/state";

const kind = (on: boolean) => ({ id: "question", title: "Questions", on });
const night = (on: boolean) => ({ on, from: "23:00", to: "07:00", zone: "UTC" });
const state = (rings: boolean, kinds = [kind(true)], quiet = false) => ({
  key: "k",
  kinds,
  night: night(quiet),
  devices: [{ id: "me", name: "iPhone", on: rings }],
});

describe("how notifications stand, in one line", () => {
  it.each([
    ["Rings on this iPhone", { state: state(true), own: "me" }, "ring", "iPhone"],
    ["Rings here, quiet from 23:00", { state: state(true, [kind(true)], true), own: "me" }, "ring", "Firefox on Linux"],
    ["Silent on this iPad", { state: state(false), own: "me" }, "ring", "iPad"],
    ["Silent here", { state: state(true), own: undefined }, "ring", "Mac"],
    ["Nothing is chosen to ring", { state: state(true, [kind(false)]), own: "me" }, "ring", "iPhone"],
    ["Rings only from the Home Screen", { state: state(true), own: "me" }, "home-screen", "iPhone"],
    ["Not allowed on this device", { state: state(true), own: "me" }, "refused", "iPhone"],
    ["No answer.", { broke: "No answer." }, "ring", "iPhone"],
    ["Asking", {}, "ring", "iPhone"],
  ] as const)("%s", (want, standing, able, device) => {
    expect(standingWords(standing, able, device)).toBe(want);
  });
});
