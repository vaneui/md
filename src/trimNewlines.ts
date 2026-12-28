/** The pattern `\n+$` takes quadratic time on a long run of blank lines. */
export function trimTrailingNewlines(code: string): string {
  let end = code.length;
  while (end > 0 && code.charCodeAt(end - 1) === 10) end--;
  return end === code.length ? code : code.slice(0, end);
}
