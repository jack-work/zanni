import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import RepoApp from "../src/repo/app";

afterEach(() => {
  cleanup();
  document.getElementById("app")?.remove();
  vi.unstubAllGlobals();
});

const host = (repo?: string) => {
  const app = document.createElement("div");
  app.id = "app";
  if (repo !== undefined) app.setAttribute("data-repo", repo);
  document.body.append(app);
};

it("says that no repositories are open where the host names no way, and asks nobody", () => {
  const asked = vi.fn();
  vi.stubGlobal("fetch", asked);
  host();
  render(<RepoApp />);
  expect(screen.getByText("No repositories are open here.")).toBeTruthy();
  expect(asked).not.toHaveBeenCalled();
});

it("shows the made-up mill only to a host that names it", async () => {
  window.location.hash = "#/repo";
  host("the made-up mill");
  render(<RepoApp />);
  expect(await screen.findByText("mill", {}, { timeout: 2000 })).toBeTruthy();
  expect(screen.getByText("made up")).toBeTruthy();
});
