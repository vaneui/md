import * as fs from 'node:fs';
import * as path from 'node:path';

// jsdom has no layout, so the space above a block is worked out from the rules of `src/styles/index.css`.

const css = fs.readFileSync(path.resolve(__dirname, '../styles/index.css'), 'utf8');

/** VaneUI's tokens, in px. */
const TOKENS: Record<string, string> = { '--spacing': '4px', '--gap': '8px' };

const MARGINS = ['margin-block-start', 'margin-block', 'margin-top', 'margin'];

/** Splits at the commas outside parentheses. */
const splitList = (text: string): string[] => {
  const parts = [''];
  let depth = 0;
  for (const character of text) {
    if (character === '(') depth++;
    if (character === ')') depth--;
    if (character === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += character;
  }
  return parts.map((part) => part.trim());
};

/** Ids, classes and elements of one selector, as one number that orders like its specificity. */
const specificity = (selector: string): number => {
  let inner = 0;
  let rest = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '');
  rest = rest.replace(/:(?:is|not|has)\(((?:[^()]|\([^()]*\))*)\)/g, (_all, list: string) => {
    inner += Math.max(...splitList(list).map(specificity));
    return '';
  });
  const count = (pattern: RegExp) => (rest.match(pattern) ?? []).length;
  const classes = count(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[\w-]+(?:\([^)]*\))?/g);
  const elements = count(/(?:^|[\s>+~])[a-z][\w-]*/g) + count(/::[\w-]+/g);
  return inner + count(/#[\w-]+/g) * 1e6 + classes * 1e3 + elements;
};

interface Declaration {
  selector: string;
  weight: number;
  style: CSSStyleDeclaration;
}

const declarations: Declaration[] = [];

function readRules(rules: CSSRuleList): void {
  for (const rule of Array.from(rules)) {
    const { selectorText, style, cssRules } = rule as CSSStyleRule & { cssRules?: CSSRuleList };
    if (selectorText) for (const selector of splitList(selectorText)) declarations.push({ selector, weight: specificity(selector), style });
    else if (cssRules) readRules(cssRules);
  }
}

/** The value the cascade gives `element` for the first of `names` a rule sets. */
function winner(element: Element, names: string[]): string | undefined {
  if (declarations.length === 0) {
    const sheet = document.createElement('style');
    sheet.textContent = css;
    document.head.append(sheet);
    readRules((sheet.sheet as CSSStyleSheet).cssRules);
    sheet.remove();
  }
  let value: string | undefined;
  let weight = -1;
  for (const declaration of declarations) {
    const own = names.map((name) => declaration.style.getPropertyValue(name).trim()).find(Boolean);
    if (own && declaration.weight >= weight && element.matches(declaration.selector)) {
      value = own;
      weight = declaration.weight;
    }
  }
  return value;
}

function px(element: Element, value: string): number {
  const variable = /var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/.exec(value);
  if (variable) {
    let holder: Element | null = element;
    let found: string | undefined;
    for (; holder && found === undefined; holder = holder.parentElement) found = winner(holder, [variable[1]]);
    const resolved = found ?? TOKENS[variable[1]] ?? variable[2];
    if (resolved === undefined) throw new Error(`${variable[1]} is not set for <${element.tagName.toLowerCase()}>`);
    return px(element, value.replace(variable[0], `(${resolved})`));
  }
  const script = value.replace(/\bcalc\(/g, '(').replace(/\b(max|min)\(/g, 'Math.$1(').replace(/([\d.]+)rem\b/g, '($1*16)').replace(/([\d.]+)px\b/g, '$1');
  if (!/^(?:Math\.(?:max|min)|[\d\s.,()+*/-])*$/.test(script)) throw new Error(`Cannot work out ${value}`);
  return new Function(`return ${script}`)() as number;
}

/** The space, in px, the stylesheet puts above `element`. */
export function spaceAbove(element: Element): number {
  const value = winner(element, MARGINS);
  return value === undefined ? 0 : px(element, value.split(/\s+(?![^(]*\))/)[0]);
}
