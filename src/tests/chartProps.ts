import * as path from 'node:path';
import * as charts from '@vaneui/charts';
import { typeProgram } from './typeProgram';

/** The props the charts of the installed `@vaneui/charts` declare, without those of the `<figure>` they pass on. */
export function chartProps(): string[] {
  const names = Object.keys(charts).filter((name) => /^[A-Z][a-z]/.test(name));
  const imports = names.map((name) => `${name}Props`);
  const program = typeProgram({
    'chart-props.ts': `import type { ${imports.join(', ')} } from '@vaneui/charts';\n${names.map((name) => `export declare const ${name}: ${name}Props;`).join('\n')}`,
  });
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(path.join(__dirname, 'chart-props.ts'))!;
  const props = new Set<string>();
  for (const symbol of checker.getExportsOfModule(checker.getSymbolAtLocation(file)!)) {
    for (const prop of checker.getPropertiesOfType(checker.getTypeOfSymbol(symbol))) {
      const own = prop.declarations?.some((node) => node.getSourceFile().fileName.includes('/@vaneui/charts/'));
      if (own) props.add(prop.name);
    }
  }
  if (!props.has('data') || !props.has('stacked')) throw new Error('The props of @vaneui/charts were not found');
  return [...props];
}
