// Per-device preferences, kept in the browser.

/** On/off switch for the typing exercise. On unless switched off. */
export function typingEnabled(): boolean {
  return typeof window === "undefined" || localStorage.getItem("typingEnabled") !== "false";
}

export function setTypingEnabled(on: boolean): void {
  localStorage.setItem("typingEnabled", String(on));
}
