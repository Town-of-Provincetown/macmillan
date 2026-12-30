// Set by the script at the top of index.html, only inside WoodBlock.
interface Window {
  twinAddress?: {
    /** The current screen: home, asset/<id>, or the Ferry Barge. */
    route(): string;
    /** Name the screen a person just opened, so WoodBlock's address follows. */
    set(path: string): void;
  };
  /** WoodBlock's own script, once it has loaded. */
  woodblock?: object;
}
