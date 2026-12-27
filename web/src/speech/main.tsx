import { createRoot } from "react-dom/client";
import { createSpeech } from "./machines";
import { SpeechPage } from "./page";
import "./speech.css";

type Stamp = (url: URL) => URL;

export function speechPage(host: HTMLElement, stamp: Stamp = (url) => url): void {
  document.documentElement.classList.add("sp-html");
  document.title = "Speech";
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", "light dark");
  createRoot(host).render(<SpeechPage speech={createSpeech(stamp)} />);
}
