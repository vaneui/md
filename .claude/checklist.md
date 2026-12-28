# Change checklist

What a change to the renderer is checked against, by the test writer before the code exists and by
the reviewer before it merges. Each line is a place where an `@vaneui/md` bug reached users because
no test looked there. A line that does not apply is skipped with the reason.

- **Streamed.** A change to how a node renders is fed to `MdStream` one character at a time, with a
  check at every step (no error card, nothing that disappears and comes back) and the final DOM equal
  to `<Md>`'s (`stream-fence.test.tsx`).
- **Server.** The main entry stays server-safe (`server-entry.test.ts`): no hooks, no context, and
  `mdContext` never reaches a VaneUI element or the DOM.
- **Sanitizer.** A new prop that can carry markup or behaviour has payloads in `fencePayloads.ts`,
  run at the floor and with `untrustedPreset`, client and server, in every spelling.
- **Two documents.** Anything that writes ids or anchors is tested with two `<Md>` and two `MdStream`
  on one page.
- **Right to left.** Code, quote bars and anything with a side under a `dir="rtl"` host on every code
  path (`direction.test.tsx`).
- **Theme slots.** A visual default lives in `defaultRendererTheme`, never as a JSX prop; a new
  renderer has its slot and an override test in `md.renderer-theme.test.tsx`.
- **Untrusted input.** Unclosed tags, deep nesting, inherited names (`constructor`, `__proto__`) and
  huge inputs return quickly (`runWithTimeout`) and render an error in place.
- **Text in boxes.** No bare text in a box; every tab stop has a role and a name.
- **Colour.** A shipped colour set (a highlighter theme) has its WCAG ratio computed in Jest.
- **Browser.** A change to how code, tables, fences, lists or quotes render is checked on vaneui.com
  at 1280 to 320px in light and dark (the audit in `CLAUDE.md`).
- **Comments.** One line of 120 characters at most, saying why, and only where the code cannot
  (`npm run check:comments`). No history and no retelling of the code or the test name.
- **README.** A new documented fence shape has a README example, which `readme-fences.test.tsx`
  renders.
