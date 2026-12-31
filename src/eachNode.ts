/** React renders nested lists by recursion, so app data a few thousand levels deep overflows the stack. */
export const MAX_RENDER_DEPTH = 100;

/** Every node of `list` that is no list, down to the depth the page shows, with the indexes that lead to it. */
export function eachNode(
  list: readonly unknown[],
  visitor: (node: unknown, path: readonly number[]) => void,
  path: readonly number[] = [],
): void {
  for (let index = 0; index < list.length; index++) {
    const node = list[index];
    const at = [...path, index];
    if (!Array.isArray(node)) visitor(node, at);
    else if (at.length <= MAX_RENDER_DEPTH) eachNode(node, visitor, at);
  }
}
