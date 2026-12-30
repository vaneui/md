import * as path from 'node:path';
import ts from 'typescript';

// Jest compiles the tests without checking their types, so a test on types asks TypeScript itself.

const root = path.resolve(__dirname, '../..');

/** Compiles `files` (name to source) as if they lay in `src/tests`, with the package's own compiler options. */
export function typeProgram(files: Record<string, string>): ts.Program {
  const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const sources = new Map(Object.entries(files).map(([name, text]) => [path.join(__dirname, name), text]));
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile, getSourceFile } = host;
  host.fileExists = (file) => sources.has(path.resolve(file)) || fileExists(file);
  host.readFile = (file) => sources.get(path.resolve(file)) ?? readFile(file);
  host.getSourceFile = (file, target, ...rest) => {
    const text = sources.get(path.resolve(file));
    return text === undefined ? getSourceFile(file, target, ...rest) : ts.createSourceFile(file, text, target, true);
  };
  return ts.createProgram([...sources.keys()], options, host);
}

/** The type errors of one of the program's files. */
export function typeErrors(program: ts.Program, name: string): string[] {
  const file = program.getSourceFile(path.join(__dirname, name));
  if (!file) throw new Error(`${name} is not in the program`);
  return ts.getPreEmitDiagnostics(program, file).map((d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
}
