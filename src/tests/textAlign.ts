import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Text } from '@vaneui/ui';

type AlignProp = 'textStart' | 'textEnd' | 'textLeft' | 'textRight' | 'textCenter';

const classesOf = (prop: AlignProp): Set<string> => {
  const template = document.createElement('template');
  template.innerHTML = renderToStaticMarkup(React.createElement(Text, { [prop]: true }, 'x'));
  return new Set(template.content.firstElementChild?.classList ?? []);
};

/**
 * The class the installed `@vaneui/ui` emits for a text-align prop: the one class `<Text {prop}>`
 * has and the same Text aligned another way lacks. Tests read alignment through it, so they ask
 * for the reading-direction start (`textStart`) or a physical side (`textLeft`) as VaneUI names
 * them, not for a class string copied from one release of the library.
 */
export const alignClass = (prop: AlignProp): string => {
  const own = classesOf(prop);
  const other = classesOf(prop === 'textEnd' ? 'textStart' : 'textEnd');
  const classes = [...own].filter((name) => !other.has(name));
  if (classes.length !== 1) {
    throw new Error(`Expected one class for ${prop}, found ${JSON.stringify(classes)}`);
  }
  return classes[0];
};
