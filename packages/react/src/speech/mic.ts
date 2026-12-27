export interface Media {
  readonly devices: Pick<MediaDevices, "getUserMedia"> | undefined;
  readonly streaming: boolean;
}

export function micFault(err: unknown): string {
  const name = err && typeof err === "object" && "name" in err ? String((err as { name: unknown }).name) : "";
  const message = err instanceof Error ? err.message : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Microphone blocked. Allow it for this site in the browser settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone found.";
  if (name === "NotReadableError" || name === "AbortError") return "The microphone is busy or not readable.";
  return "Could not record: " + (message || name || "unknown error");
}

export function canRecord(media: Media): boolean {
  return !!media.devices && typeof media.devices.getUserMedia === "function" && media.streaming;
}
