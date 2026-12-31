import { attributeValue } from "./attributeValue";
import { fenceCheckOf } from "./fenceCheck";
import type { SanitizePolicy } from "./sanitize";
import { expandShorthand, sanitizeSpecProps, type ComponentRegistry, type ComponentSpec } from "./spec";
import { MAX_SPEC_DEPTH, registeredComponent } from "./specComponent";

/** The first error card a spec would render, or `undefined`. Walks the spec as `renderSpec` does. */
export function specError(spec: unknown, registry: ComponentRegistry, sanitize?: SanitizePolicy): string | undefined {
  const expanded = expandShorthand(spec);
  return firstError(Array.isArray(expanded) ? expanded : [expanded], registry, sanitize, 0);
}

function firstError(
  nodes: readonly unknown[],
  registry: ComponentRegistry,
  sanitize: SanitizePolicy | undefined,
  depth: number,
): string | undefined {
  for (const node of nodes) {
    const error = nodeError(node, registry, sanitize, depth);
    if (error !== undefined) return error;
  }
  return undefined;
}

function nodeError(
  spec: unknown,
  registry: ComponentRegistry,
  sanitize: SanitizePolicy | undefined,
  depth: number,
): string | undefined {
  if (depth > MAX_SPEC_DEPTH || spec == null || typeof spec !== "object") return undefined;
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
  return Array.isArray(children) ? firstError(children, registry, sanitize, depth + 1) : undefined;
}
