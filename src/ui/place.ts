let current = () => "home";

/** The address of the screen under an open asset or close-up. */
export const place = () => current();

export function setPlace(fn: () => string): void {
  current = fn;
}
