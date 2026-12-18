/**
 * Where a `vaneui` fence component keeps the check of its props: a function that takes the props
 * the fence passes and returns the message of the error card the component would render instead,
 * or `undefined` when it renders. The chart entries of `@vaneui/md/charts` carry one, so
 * `MdStream` can tell a chart whose data has not arrived yet from one that renders, and hold the
 * fence until it does. A global symbol, so separately bundled entries share it. Internal.
 */
export const FENCE_CHECK: unique symbol = Symbol.for("@vaneui/md/fenceCheck");

export type FenceCheck = (props: Record<string, unknown>) => string | undefined;

/** The check a registry component carries, if any. */
export function fenceCheckOf(component: unknown): FenceCheck | undefined {
  if ((typeof component !== "function" && typeof component !== "object") || component === null) return undefined;
  const check: unknown = (component as { [FENCE_CHECK]?: unknown })[FENCE_CHECK];
  return typeof check === "function" ? (check as FenceCheck) : undefined;
}
