let current = () => "home";

/** The address of the screen under an open asset. */
export const place = () => current();

export function setPlace(fn: () => string): void {
  current = fn;
}
