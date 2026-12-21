import { attributeValue } from "./attributeValue";
import { fenceCheckOf } from "./fenceCheck";
import type { SanitizePolicy } from "./sanitize";
import { expandShorthand, sanitizeSpecProps, type ComponentRegistry, type ComponentSpec } from "./spec";
import { MAX_SPEC_DEPTH, registeredComponent } from "./specComponent";

/**
 * The first error card a spec would render: the message a registry component's fence check
 * (`FENCE_CHECK`) returns for the props the fence passes it, or `undefined` when every component
 * renders. Walks the spec the way `renderSpec` does (shorthand, depth cap, `allowComponents`,
 * sanitized props, no `id` that is not a string or a finite number). Internal: `MdStream` holds a
 * streaming fence while this finds an error, and no entry exports it.
 */
export function specError(
  spec: unknown,
  registry: ComponentRegistry,
  sanitize?: SanitizePolicy,
  depth = 0,
): string | undefined {
  if (depth > MAX_SPEC_DEPTH) return undefined;
  if (depth === 0) spec = expandShorthand(spec);
  if (spec == null || typeof spec !== "object" || Array.isArray(spec)) return undefined;
  const obj = spec as ComponentSpec;
  if (typeof obj.component !== "string") return undefined;
  if (sanitize?.allowComponents && !sanitize.allowComponents.includes(obj.component)) return undefined;
  const Component = registeredComponent(registry, obj.component);
  if (!Component) return undefined;
  const { component: _ignored, text: _text, children, ...props } = obj;
  void _ignored;
  void _text;
  if (attributeValue(props.id) === undefined) delete props.id;
  const error = fenceCheckOf(Component)?.(sanitizeSpecProps(props, sanitize));
  if (error !== undefined) return error;
  if (!Array.isArray(children)) return undefined;
  for (const child of children) {
    const childError = specError(child, registry, sanitize, depth + 1);
    if (childError !== undefined) return childError;
  }
  return undefined;
}
