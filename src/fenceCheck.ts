/** A chart entry's props check, which `MdStream` asks too. A global symbol, so every bundle shares it. */
export const FENCE_CHECK: unique symbol = Symbol.for("@vaneui/md/fenceCheck");

export type FenceCheck = (props: Record<string, unknown>) => string | undefined;

/** The check a registry component carries, if any. */
export function fenceCheckOf(component: unknown): FenceCheck | undefined {
  if ((typeof component !== "function" && typeof component !== "object") || component === null) return undefined;
  const check: unknown = (component as { [FENCE_CHECK]?: unknown })[FENCE_CHECK];
  return typeof check === "function" ? (check as FenceCheck) : undefined;
}
