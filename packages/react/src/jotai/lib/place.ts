const PLACE = "fw.place";

export function keepPlace(): void {
  try {
    window.sessionStorage.setItem(PLACE, window.location.hash);
  } catch {
    return;
  }
}

export function takePlace(): string {
  try {
    const place = window.sessionStorage.getItem(PLACE) ?? "";
    window.sessionStorage.removeItem(PLACE);
    return place;
  } catch {
    return "";
  }
}
