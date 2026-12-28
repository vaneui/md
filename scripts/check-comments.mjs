// Fails on a comment longer than one line of 120 characters: node scripts/check-comments.mjs [file ...]

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';

const MAX_LENGTH = 120;
const CHECKED = /\.([cm]?[jt]sx?|css|html|ya?ml)$/;

/** A line that a tool reads, such as `eslint-disable-next-line`. */
const DIRECTIVE = /^(@ts-|eslint|prettier-|istanbul |c8 |v8 |@jest|@vite|webpack|\/ *<reference).*$/;

/** @typedef {{ start: number, end: number }} Range */

/**
 * @param {string} file
 * @param {string} text
 * @returns {Range[]}
 */
function commentsInCode(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  /** @type {Map<number, Range>} */
  const found = new Map();
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isJSDoc(node) || ts.isJsxText(node)) return;
    const children = node.getChildren(source);
    children.forEach(visit);
    if (children.length > 0) return;
    const onSameLine = ts.getTrailingCommentRanges(text, node.pos) ?? [];
    const onLinesBefore = ts.getLeadingCommentRanges(text, node.pos) ?? [];
    for (const { pos, end } of [...onSameLine, ...onLinesBefore]) found.set(pos, { start: pos, end });
  };
  visit(source);
  return [...found.values()].sort((a, b) => a.start - b.start);
}

/**
 * @param {string} file
 * @param {string} text
 * @returns {Range[]}
 */
function commentsIn(file, text) {
  /** @param {RegExp} pattern */
  const matches = (pattern) =>
    [...text.matchAll(pattern)].map((match) => ({ start: match.index, end: match.index + match[0].length }));
  if (/\.css$/.test(file)) return matches(/\/\*[^]*?\*\//g);
  if (/\.html$/.test(file)) return matches(/<!--[^]*?-->/g);
  if (/\.ya?ml$/.test(file)) return matches(/(?<=^[ \t]*)#.*/gm);
  return commentsInCode(file, text);
}

/** @param {string} comment */
function withoutMarkers(comment) {
  if (/^(\/\/|#)/.test(comment)) return comment.replace(/^[ \t]*(\/\/+|#+) ?/gm, '').trim();
  return comment.replace(/^(\/\*+|<!--)|(\*+\/|-->)$/g, '').replace(/^[ \t]*\* ?/gm, '').trim();
}

/**
 * Line comments under each other read as one comment, so they count as one.
 * @param {string} text
 * @param {Range[]} comments
 */
function joinLines(text, comments) {
  /** @param {Range} comment */
  const isOwnLine = ({ start, end }) => {
    const before = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
    const comment = text.slice(start, end);
    return before.trim() === '' && /^(\/\/|#)/.test(comment) && !DIRECTIVE.test(withoutMarkers(comment));
  };
  /** @type {Range[]} */
  const joined = [];
  for (const comment of comments) {
    const above = joined.at(-1);
    const touches = above && /^\r?\n[ \t]*$/.test(text.slice(above.end, comment.start));
    if (above && touches && isOwnLine(above) && isOwnLine(comment)) above.end = comment.end;
    else joined.push(comment);
  }
  return joined;
}

/**
 * Leaves the type out of a JSDoc tag: only the words are for a reader.
 * @param {string} tag
 */
function withoutType(tag) {
  const opening = /^@\w+\s*\{/.exec(tag);
  if (!opening) return tag;
  let end = opening[0].length;
  for (let depth = 1; depth > 0 && end < tag.length; end++) {
    if (tag[end] === '{') depth++;
    if (tag[end] === '}') depth--;
  }
  return tag.slice(end).trim();
}

/** @param {string} comment */
function isLong(comment) {
  const words = withoutMarkers(comment);
  if (DIRECTIVE.test(words)) return false;
  const parts = comment.startsWith('/**') ? words.split(/^(?=@\w)/m).map((part) => withoutType(part).trim()) : [words];
  return parts.some((part) => part.includes('\n') || part.length > MAX_LENGTH);
}

const listed = () =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n');
const files = process.argv.length > 2 ? process.argv.slice(2) : listed();

let count = 0;
for (const file of files.filter((name) => CHECKED.test(name) && existsSync(name))) {
  const text = readFileSync(file, 'utf8');
  for (const { start, end } of joinLines(text, commentsIn(file, text))) {
    const comment = text.slice(start, end);
    if (!isLong(comment)) continue;
    count++;
    console.error(`${file}:${text.slice(0, start).split('\n').length}  ${withoutMarkers(comment).split('\n')[0].slice(0, 80)}`);
  }
}
if (count > 0) {
  console.error(`\n${count} long comment(s). Say why in one line of ${MAX_LENGTH} characters, or make the code say it.`);
  process.exit(1);
}
