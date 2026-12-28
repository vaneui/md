import React from 'react';
import { defaultRegistry } from '../registry';
import type { ComponentRegistry } from '../spec';

// The installed `@vaneui/ui` writes `as` as an attribute, so these components render it as the next one will.

/** Checks nothing, so a value the sanitizer let through shows up in the output. */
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
