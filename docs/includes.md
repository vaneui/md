# Including other files: the rare cases

[Including other files](../README.md#including-other-files) in the README shows how `resolveIncludes` works.
This page holds the cases you need only when an include does something you did not expect.

## Which tags are expanded

- `{% include "x.md" %}`, `{% include "x.md" /%}`, `{% include file="x.md" %}` and `{% include file="x.md" /%}`, with double or single quotes.
- The tag must be alone on its line. Spaces and quote markers (`> `, nested `> > `) before it are fine. A tag with anything else on its line, such as a list marker (`- {% include "x.md" %}`), stays as written.
- Tags inside a code block with a fence (three or more backticks or tildes) stay as written, so your docs can show the syntax.
- Tags inside an HTML comment (`<!-- ... -->`) stay as written, so you can switch an include off.
- Tags inside the frontmatter of the entry file stay as written.
- Other tags are not touched. `{% partial %}` runs later, when `<Md>` renders.

## Paths

- A path is read from the folder of the file that holds the tag, also in an included file. A leading `/` or `\` starts at `root`.
- Every include must stay inside `root`. Only `.md`, `.mdoc` and `.markdown` files can be included, unless you change `extensions`. So a tag like `{% include "/.env" %}` cannot show a secret.
- With the default reader, symlinks are followed first. The real path of an include must be inside the real path of `root`, a loop through a symlink is reported as a cycle, and the file is read from the real path that was checked.
- A file included several times is read once per call.

## What an included file becomes

- It loses its frontmatter, its byte order mark and the empty lines at its end. The result uses LF line endings.
- An empty file removes the line of the tag.
- Each line gets what stands before the tag. An include inside a list item stays in that item, and an include in a quote stays in the quote. Empty lines get the prefix without spaces at the end (`>` in a quote), so the quote does not break.
- With something before the tag, tabs in front of an included line's text become spaces (a tab stop every 4 columns), so its lists and blocks keep their shape. Tabs in code are kept. One exception: a code line that looks like the end of the code block but is indented 4 or more columns gets spaces, because that is what keeps it code.
- After a prefix that ends in `>`, a line that starts with a space or a tab gets one more space, because Markdown reads the first space after `>` as part of the marker.
- If an included file ends inside a code block, the block is closed, so the rest of the page does not turn into code.
- The entry file loses its byte order mark and keeps its own frontmatter as written.

## How code blocks and comments are found

`resolveIncludes` reads the text line by line, the way `<Md>` will read the result, inside quotes and list items too:

- A fence indented 4 or more columns is text.
- Only a bullet or the number 1 can start a list in the middle of a paragraph.
- A code block and a comment end with the list item or quote they are in.
- `<!--` starts a comment only when a `-->` follows it. A comment that an included file opens and does not close can therefore hide text of the page after it, up to the next `-->`.

It reads a few rare things in a simpler way than `<Md>` does, so there it can find a code block or a comment where `<Md>` finds none, or the other way round:

- Tables, link definitions (`[name]: /url`) and Markdoc tags over several lines are read as paragraph text.
- A tab after a second `>` on a line is measured from the start of the line, not from the inner quote.
- A tag indented 4 or more columns in the middle of a paragraph is expanded, also inside a comment that starts in that paragraph.
- In a file that starts with a quote whose first line is `---`, `<Md>` reads frontmatter up to the next `---` in that quote.

## Errors

A failed include throws an `IncludeError`, unless you pass `onError`. It has:

| Field | What it holds |
|---|---|
| `code` | `"not-found"`, `"cycle"`, `"max-depth"`, `"limit"`, `"outside-root"`, `"extension"` or `"read-failed"` |
| `target` | The path as written in the tag |
| `file` | The path it points at, when there is one |
| `from`, `line` | The file with the tag, and its line, counted from 1 |
| `chain` | The files that led there |
| `cause` | The error of the reader, for `"read-failed"` |

The message names the tag and where it is: `Include "parts/x.md" not found (in guide/page.md:12)`, `Include cycle: a.md -> b.md -> a.md (in b.md:3)`.

- An error that your own `onError` or `onInclude` throws is passed on unchanged.
- `instanceof IncludeError` also knows an error from the other build of the package (CommonJS or ES module), should both be loaded.
- Wrong options throw before any file is read: a `TypeError` for a wrong type (a `source` that is not a string, an empty `filePath`), a `RangeError` for a negative or `NaN` `maxDepth`, `maxIncludes` or `maxOutputLength`.

## The limits

- `maxDepth` (16): how deep includes may nest. The entry file is depth 0.
- `maxIncludes` (1000): how many includes one call may do. A file counts each time it is included.
- `maxOutputLength` (10,000,000 characters): how long the result may get. The text of the source counts from the start, and each included line counts with its prefix before it is added. This error is always thrown, without `onError`. A source with no includes is returned whatever its length.
