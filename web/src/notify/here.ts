const KNOWN = "fw.notify.here";

export function knownHere(): boolean {
  try {
    return localStorage.getItem(KNOWN) === "yes";
  } catch {
    return false;
  }
}

function keep(here: boolean): void {
  try {
    if (here) localStorage.setItem(KNOWN, "yes");
    else localStorage.removeItem(KNOWN);
  } catch {
    return;
  }
}

export function hereAsker(base: string): () => Promise<boolean> {
  let answer: Promise<boolean> | undefined;
  const ask = async (): Promise<boolean> => {
    try {
      const { status } = await window.fetch(new URL(base, document.baseURI), {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "manual",
        headers: { Accept: "application/json" },
      });
      if (status === 200 || status === 404) keep(status === 200);
      else answer = undefined;
    } catch {
      answer = undefined;
    }
    return knownHere();
  };
  return () => (answer ??= ask());
}
