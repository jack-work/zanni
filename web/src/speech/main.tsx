import { createRoot } from "react-dom/client";
import { createSpeech } from "./machines";
import { SpeechPage } from "./page";
import "./speech.css";

export function speechPage(host: HTMLElement, stamp: (url: URL) => URL): void {
  document.documentElement.classList.add("sp-html");
  document.title = "Speech";
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", "light dark");
  createRoot(host).render(<SpeechPage speech={createSpeech(stamp)} />);
}
