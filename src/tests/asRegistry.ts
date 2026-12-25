import React from 'react';
import { defaultRegistry } from '../registry';
import type { ComponentRegistry } from '../spec';

// Shared by the tests of a fence's `as` prop. The next minor of `@vaneui/ui` adds `as` as the new name of
// the `tag` prop on every component (`tag` keeps working, and `as` wins when both are given). The
// installed release does not know `as`: it writes it on the element as an attribute, so a test
// with the default registry alone would not see the element a fence asked for.

/**
 * The component as the next `@vaneui/ui` has it: it renders the element its `as` names, before the one its
 * `tag` names. It renders whatever it is given, checking nothing, so a value the sanitizer let
 * through shows: `script` as a `<script>`, and a map or a number as React's "Element type is
 * invalid", which stops the whole document.
 */
export const rendersAs = (Component: React.ComponentType<any>): React.ComponentType<any> => {
  const RendersAs = (props: Record<string, unknown>) => {
    if (!('as' in props)) return React.createElement(Component, props);
    const { as, ...rest } = props;
    return React.createElement(Component, { ...rest, tag: as });
  };
  RendersAs.displayName = `RendersAs(${Component.displayName ?? Component.name})`;
  return RendersAs;
};

/** `defaultRegistry` with components that render their `as`. */
export const asRegistry: ComponentRegistry = Object.fromEntries(
  Object.entries(defaultRegistry).map(([name, Component]) => [name, rendersAs(Component)]),
);
