import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Text } from '@vaneui/ui';

type AlignProp = 'textStart' | 'textEnd' | 'textLeft' | 'textRight' | 'textCenter';

const classesOf = (prop: AlignProp): Set<string> => {
  const template = document.createElement('template');
  template.innerHTML = renderToStaticMarkup(React.createElement(Text, { [prop]: true }, 'x'));
  return new Set(template.content.firstElementChild?.classList ?? []);
};

/** Asks the installed library for the class, so the tests hold no class string of one release. */
export const alignClass = (prop: AlignProp): string => {
  const own = classesOf(prop);
  const other = classesOf(prop === 'textEnd' ? 'textStart' : 'textEnd');
  const classes = [...own].filter((name) => !other.has(name));
  if (classes.length !== 1) {
    throw new Error(`Expected one class for ${prop}, found ${JSON.stringify(classes)}`);
  }
  return classes[0];
};
