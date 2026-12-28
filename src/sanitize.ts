/** Tightens the always-on floor for the props of `vaneui` fences. No policy can switch the floor off. */
export interface SanitizePolicy {
  /** Allowed URL schemes, lowercase with the colon (e.g. `"https:"`); others are dropped, relative URLs always pass. */
  allowedProtocols?: string[];
  /** More prop names to drop. Wins over `allowedProps`. `tag` and `as` are one prop. */
  blockedProps?: string[];
  /** If set, only these component names may render; others become nothing. */
  allowComponents?: string[];
  /** Passes only known props with primitive values: VaneUI's boolean props, text and a few inert attributes. */
  knownPropsOnly?: boolean;
  /** Props that pass in allow-list mode, with any value, such as `["className"]` or your own components' props. */
  allowedProps?: string[];
  /** Elements `tag` and `as` may name, in place of the built-in list. `script`, `iframe` and the like never pass. */
  allowedTags?: string[];
}

/** For fences written by users or AI: known props only, and only common URL schemes. */
export const strictSanitizePolicy: SanitizePolicy = {
  allowedProtocols: ["http:", "https:", "mailto:", "tel:"],
  knownPropsOnly: true,
};
