# Changelog

All notable changes to `@vaneui/md` are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The entries for
1.3.0 and earlier were written afterwards from the commit history, and each date is the date of
the release commit.

## Unreleased

### Added

- `SegmentedBar`, the thirteenth chart of `@vaneui/charts`, works in a `vaneui` fence.
- A `ScatterChart` in a fence takes `sizeFormat`, and names its axes with `x: { key: spend, label: Spend }`
  (`y` and `size` too), as `@vaneui/charts` 0.3 does.
- A map in a fence can hold components next to props: `Card:` with the keys `id: plan`, `Title: Pro` and
  `Text: For a team` is a card with an id, a title and a text. Before, such a key took the place of the
  card, or React logged errors.
- A fence can hold several components, one after the other or as a list. Before, it rendered nothing.
  `renderSpec` returns a list for such a spec.
- Your highlighter gets what stands after the language of a code block as its third argument, `meta`:
  `title="app.tsx" {2}` in ` ```tsx title="app.tsx" {2} `. The type promised it, but it was never passed.
- `splitBlocks` and `useMdStream` take `{ tagSyntax: false }`, for text you render with
  `<Md tagSyntax={false}>`. Without it they could split such text in other places than `<Md>` does.

### Changed

- HTML comments (`<!-- note -->`) are left out of the page. They were printed as text, so a private note
  in a Markdown file reached the readers. In inline code and code blocks they still show. `resolveIncludes`
  does not expand a tag inside a comment.
- `MdStream` hides a comment that has no end yet, until a blank line or the end of the list item or quote it
  is in. `<Md>` shows it as text, so render the finished text with `<Md>`.
- The blocks inside a list item (a second paragraph, a code block, a table, a quote) have space between
  them: 8px, as between the items, with `@vaneui/md/styles`. They were glued together. The text of the item becomes a paragraph
  (`<p>`) when such a block follows it. Every item has the class `vaneui-md-item`, and
  `--md-item-space` sets the space.
- An image in a sentence stays on the line, and a row of badges stays a row. Each image took a line of its
  own. An image alone in its paragraph looks as before. To change it, use `rendererTheme.mdImage`.
- Charts in a fence need `@vaneui/charts` 0.3, 0.4 or 0.5, which npm now installs next to this package
  without an error. 0.1, the only version it took before, is dropped: `@vaneui/md/charts` does not load with
  it. 0.2 is left out because a `ScatterChart` with named axes stops the whole page there.
- `expandShorthand` gives a list for a map with several components. It leaves a map in a prop as you wrote
  it: `{ hero: { Card: "Hi" } }` had its `Card` turned into a component. And it turns a number, `true` or
  `false` among the children into text.
- Tables and error cards no longer carry the class `my-4`. In an app with its own Tailwind build it made
  the space around them larger than around other blocks (36px, not 20px).
- The document gets `noGap` from `defaultRendererTheme.mdDocument`, no longer from the renderer, so
  `rendererTheme={{ mdDocument: { gap: true } }}` works without a warning. If you give a
  `RendererThemeContext.Provider` a theme of your own, spread `defaultRendererTheme` into it, or the
  document gets a gap on top of the space from the stylesheet.
- A plain code block (no highlighter) follows the size of its card, as highlighted code does:
  `rendererTheme={{ mdFence: { lg: true } }}` makes the code larger too. It was always 14px, which it
  still is by default.
- The bold word "Error:" in an error follows `rendererTheme.mdStrong`, and an error card keeps the class
  you set in `rendererTheme.mdError`.
- The types of `rendererTheme` no longer offer `tag` for paragraphs, headings, text, bold, italic,
  struck-through text and errors in a line. It never did anything there.
- `config.nodes` takes Markdoc's own `Schema` type, so a node you write as a Markdoc schema, or make from
  `Markdoc.nodes`, type-checks. An attribute type in lower case (`type: "string"`), which Markdoc does not
  know, no longer does: write `type: String`.
- A bullet list no longer passes `listDisc` to its `List`, whose default it is. Nested lists look as before.
- The package is smaller: comments in the shipped code and types are one line each. The props of `<Md>`
  and the options of `resolveIncludes` keep a one-line hint in your editor, and the README has the rest.

### Fixed

- A number, `true` or `false` as the content of a component in a fence shows as text: `Badge success: 12`,
  `Text: 5`, `Text: true`. It was left out without a word, so a price or a count disappeared. YAML reads
  `9.90` as 9.9: put it in quotes to keep the zero. In a `Divider`, `Img`, `Progress` or `Spinner`, which
  need no content, it is still left out: `Divider: true` is a plain divider.
- Charts keep their on/off props under the untrusted policy: `chartFenceProps` now holds `stacked`,
  `noGrid`, `noLegend` and the others. Before, `BarChart stacked` was drawn as grouped bars.
- A `sizeFormat` that `Intl.NumberFormat` rejects no longer stops the whole document. It is dropped, like
  `format`.
- `collapseShorthand` keeps text, numbers and `false` among the children of a component. An editor that
  saved a fence through it turned the text `hello` into a map of its letters.
- The `styles` of a preset arrive as written in the server HTML on React 18, where `>`, `"` and `&` came
  out as `&gt;`, `&quot;` and `&amp;` and those rules did not apply until the page had loaded its scripts.
  A `</style` in them cannot end the style sheet.
- A document that starts with a byte order mark (as some editors save it) keeps its first heading. It was
  read as a paragraph.
- A numbered list that starts at 0 shows 0. It started at 1.
- `headingAnchors`, `rewriteLinks` and `visit` no longer throw on data that holds lists nested thousands of
  levels deep. They stop 100 lists deep, as the page does.
- `MdStream` no longer throws on a `vaneui` fence whose YAML holds itself (`Card: &a [*a]`) while it
  streams. `<Md>` shows an error card for it, as before.
- The README no longer tells you to call `parseMarkdown`, which the package does not export. It lists what
  Markdown `<Md>` reads, and all props of `<Md>`. The rare cases of `resolveIncludes` moved to
  `docs/includes.md`.

## 1.7.2

`2026-12-25`

### Security

- `as` in a `vaneui` fence is now checked like `tag`. `@vaneui/ui` 1.17.0 adds `as` as the new name
  of the `tag` prop. Unless the prop allow-list was on (`untrustedPreset`, `strictSanitizePolicy`), a
  fence passed `as` on unchecked, so with that version `as: script` would render a `<script>`, and
  `as: iframe` or `as: style` those elements. Install this release before `@vaneui/ui` 1.17.0, or
  together with it.
- `as` in a fence now takes the same elements as `tag`. Any other value is dropped, also on your own
  registry components. To let a fence name other elements, set a policy's `allowedTags`. When a fence
  sets both `tag` and `as`, each is checked on its own.
- `tag` and `as` count as one prop in a `SanitizePolicy`: `allowedTags` applies to both, and either
  name in `allowedProps` or `blockedProps` covers both. `untrustedPreset` and `strictSanitizePolicy`
  drop `as`, as before.
- An `as` that a `transform` hook sets on a built-in renderer is kept only when it names an element
  (an element name or a component), like its `tag`. Any other value is dropped.

## 1.7.1

`2026-12-21`

### Security

- An attribute value React cannot write no longer stops a document from rendering or writes junk
  into it. Markdoc passes an annotation's value as it is written, whatever type the node declares,
  so plain Markdown such as `# Heading {% id={toString: 1} %}`, `| c {% colspan={toString: 1} %} |`
  or `| Head {% width={toString: 1} %} |` made React throw, and the whole document rendered
  nothing, with the default config and under `untrustedPreset` alike; so did a frontmatter variable
  that holds such a map (`{% id=$markdoc.frontmatter.x %}`). Other maps were written as junk
  (`id="[object Object]"`, `width:[object Object]`), NaN and Infinity as `NaN` and `Infinity`, a
  code block's `content` that is not text made React throw and a `language` that is not text was
  written as `Code, [object Object]`, and a boolean `id`, `colspan` or `rowspan` made React log an
  error. Such a value is now dropped, and the node renders as it does without it: on every built-in
  renderer, also when a `transform` hook sets it (`href`, `src`, `alt`, `title`, `content` and the
  others); a code block whose `content` is not text shows its own body, and one whose `language` is
  not text has no language. A list was written as its items joined by commas (`id="1,2"`), also a
  list a `transform` hook set on an attribute (`srcSet: ["/a.png 1x", "/b.png 2x"]`,
  `data-x: ["a", "b"]`); it is now dropped, so give such an attribute as one string
  (`srcSet: "/a.png 1x, /b.png 2x"`). A `theme` a `transform` hook set on a built-in renderer
  (`theme: "dark"`) made its `@vaneui/ui` element throw `theme.getComponentConfig is not a
  function`, which stopped the document in 1.7.0 too; it is now dropped unless it is a `@vaneui/ui`
  component theme. A `className` or `class` a hook set that is not a string, and a `tag` that names
  no element, are dropped as well, and the node renders as it does without them: a number or a
  boolean made the renderer's `@vaneui/ui` element throw `className.split is not a function` or
  "Element type is invalid", which stopped the document in 1.7.0 too, and a `tag` of `null`,
  `undefined` or `""` took the place of the element a paragraph, bold, italic, struck-through or
  text renderer chooses itself (`p`, `strong`, `em`, `s`, `span`). A string `className` or `class`,
  and a `tag` that is an element name, a component or a `forwardRef` or `memo` object, are kept.
  `headingAnchors` gives a heading whose id is not
  text an id made from its text; it kept the value, and with `link: true` threw on a map whose
  `toString` is not a function and linked other maps to `#[object Object]`. It now also counts an
  id that is a number (`{% id=12 %}`, `{% id=0 %}`) as the heading's own id, which repeats avoid,
  where it ignored it, or replaced 0 with a slug. A string or a finite number is written as before.
  `Markdoc.validate` with the package's tags no longer throws on a partial tag whose `file` is such
  a map (`{% partial file={toString: 1} /%}`, a list holding one, or a frontmatter variable that
  holds one once the variables are resolved): it threw `Cannot convert object to primitive value`
  instead of returning its errors, and named any other map or list as junk
  (``Partial `[object Object]` not found``, ``Partial `1,2` not found``). A `file` that is not a
  string, a number included, is now reported as an `attribute-type-invalid` error that names the
  attribute and the value's type, never the value; an unknown name is reported as before.
- Variable data shaped like a Markdoc tag no longer renders as an element. Markdoc's React renderer
  takes any object whose `$$mdtype` is `"Tag"` for a tag, and the value of a variable reached it
  unchanged: a YAML frontmatter, the `frontmatter` prop, `config.variables`, a preset's `variables`
  and a partial's `variables`. So with the README's setup for untrusted content (`untrustedPreset`
  with `parseYamlFrontmatter`, and with `sanitize={strictSanitizePolicy}` too), a frontmatter value
  `x: {$$mdtype: Tag, name: script, children: ["alert(1)"]}` read with
  `{% $markdoc.frontmatter.x %}` wrote `<script>alert(1)</script>` into the server HTML, and one
  with `attributes: {dangerouslySetInnerHTML: {__html: "<img src=x onerror=alert(1)>"}}` put that
  image in the page with its `onerror` handler live, through `<Md>`, the client `Md` and
  `MdStream`, in 1.7.0 and earlier releases too. An `iframe` with `srcDoc`, a `meta` refresh, a
  `base` or a `form` got through the same way, also inside a list or a map, in an annotation (`{% id=$markdoc.frontmatter.x %}` wrote
  `id="[object Object]"`) and in an attribute of an app's own tag, whose component was handed an
  element. A `name` that names no element threw "Element type is invalid", `children` that are not
  a list threw `children.map is not a function`, and a shape that holds itself overflowed the
  stack, each stopping the whole document; `headingAnchors`, `rewriteLinks` and hooks built on
  `visit` threw on such data before the document rendered. Only `tagSyntax: false` prevented it.
  Such data now renders as nothing, like any other map, wherever the Markdown reads it, and the
  rest of the document renders. It is made inert after `Markdoc.transform`, before the `transform`
  hook runs, and again after the hook, for data the hook puts in. That includes the props and
  children of a React element a hook puts in an attribute value (a prop of an app's own component):
  Markdoc's renderer walks them as well, so such data among them wrote the element it names; it
  becomes `null` there, and the element is created again with its type, key and ref. A tag is an
  instance of a class: `Markdoc.Tag` from any copy of Markdoc, or a class derived from it. A plain
  object with `$$mdtype: "Tag"` that a `transform` hook adds, such as the tags of a tree the hook
  copies through JSON (see Changed), renders as nothing too, so build the tags a hook adds with
  `new Markdoc.Tag(...)`. Variable data that holds
  itself (a YAML alias such as `x: &a [b, *a]`), read as content or as an attribute value,
  overflowed the stack in Markdoc's renderer and stopped the document; it is now cut where it
  comes back.
- A `vaneui` fence prop whose value cannot be turned into text no longer stops the document. At the
  floor (no sanitize policy) a prop such as `title: {toString: 1}` or `aria-label: [{toString: 1}]`
  reached the component, React threw on it, and the whole document rendered nothing. An `id` that
  holds one made the element's key throw, so the fence rendered as a `vaneui spec parse error` card
  with its YAML, under `untrustedPreset` too, and siblings whose ids were other maps shared one key.
  The floor now drops a value that cannot be turned into text, read without calling any function it
  holds, and keeps plain maps and lists, which an app's own registry components take. An `id` keys
  the element and reaches the component only when it is a string or a finite number.
- A `vaneui` fence value that a component writes as text or renders as content no longer stops the
  document. Each of these made the chart or the component throw, at the floor (no sanitize policy),
  so the whole document rendered nothing, in 1.7.0 too. A chart's label cell that is a map whose own
  `toString` is not a function (`{month: {toString: 1}}`), or a list holding one, in the `x` column
  of a `BarChart`, `LineChart`, `AreaChart` or `ComboChart`, the `label` or `group` column of a
  `ScatterChart` or the `y` column of a `Heatmap`, threw `Cannot convert object to primitive value`,
  also with `chartFenceProps` under the strict policy (the README setup for untrusted charts); any
  other map was written as an `[object Object]` axis label, legend entry and table row, and a list
  as its items joined by commas. Such a cell now counts as missing, as in a row without it, and the
  other rows keep their labels. A label column named like a property every object has
  (`x: constructor`) wrote that function as every label (`function Object() { [native code] }`);
  only the rows' own cells are read now. A chart's `aria-label` that is a map or a list threw
  `Objects are not valid as a React child` as the caption of its data table, and was written as
  `aria-label="[object Object]"` on a `Gauge`, `Sparkline` or `BarList`; only a string or a finite
  number names a chart now, and anything else is dropped. A `ScatterChart`'s `xFormat` was passed
  on unchecked, so options `Intl.NumberFormat` rejects (`{style: currency}` without a currency)
  threw; it is checked like `format`, and dropped when rejected. A `ListItem`'s `icon` or a
  `Blockquote`'s `cite` holding a map (an empty one too) or a list holding one threw
  `Objects are not valid as a React child`; it is now dropped, and the item or quote keeps its
  text, while text and numbers render as before. A prop named `theme` (`theme: dark`, `theme: 1`,
  `theme: null`, a map, a list) threw `theme.getComponentConfig is not a function` on each of the
  36 components of `defaultRegistry`, which render through the theme they are given in place of
  their own; it is now dropped on those components, which the floor knows by identity, under any
  registry name. An app's own registry component still gets `theme`, `icon` and `cite` as given.
  The untrusted level (`untrustedPreset`) dropped the `aria-label` map, `icon`, `cite` and `theme`
  already.
- Variable data React cannot render no longer stops the document. Read as content
  (`{% $markdoc.frontmatter.date %}`), a class instance made React throw "Objects are not valid as a
  React child", so the whole document rendered nothing, in 1.7.0 too: a `Date` (YAML `!!timestamp`),
  a `RegExp`, an `Error`, a `URL`, a `WeakMap`, an `ArrayBuffer`, a boxed number or boolean, or an
  app's own class, from a YAML frontmatter, the `frontmatter` prop, `config.variables` or a preset.
  React wrote the members of a `Set` (YAML `!!set`) and the keys and values of a `Map` (`!!omap`)
  one after another, and threw on a member that is a map. A promise made Markdoc's transform return
  a promise in place of the document, which rendered nothing. Each of these now renders as nothing
  in its place, like a map, and the rest of the document renders; give a date as text in the data
  to show it. As an attribute value on a built-in renderer (`{% id=$markdoc.frontmatter.date %}`) a
  class instance was written as its text (a date in the time zone of the machine that rendered it,
  so server and client markup differed); it is now dropped, like a map. In a `vaneui` fence a date,
  a set or a map from YAML's explicit tags reached the component as an empty map and binary data
  as a map of its bytes, so a date `title`, `aria-label`, `data-*` attribute or `Link` `href` was
  written as `[object Object]` and binary data as a `Text` value was spread into props named `0`,
  `1` and so on, one per byte; the floor now drops a class instance, or a list holding one, at
  every sanitize level. A date in a chart's data reaches the chart as a date, which it reads like a
  date from an app's own data, where it reached it as an empty map.
- Values nested deep in tag syntax no longer stop the document. Markdoc parses a tag's attribute
  values and function arguments, and resolves them in the transform, by recursion: a list or map
  nested 2,000 levels deep in an annotation (`## Heading {% id=[[[...]]] %}`), a partial's
  `variables` 1,000 levels deep, function calls nested 4,000 deep in a condition, or such a value
  in an attribute of an app's own tag overflowed the call stack, so the whole document threw, also
  under `untrustedPreset` and in 1.7.0; from about 10,000 levels the parse itself overflowed, so
  `parseMarkdown`, `splitBlocks` and `useMdStream` threw too. A tag whose lists, maps and function
  calls nest more than 100 levels deep (outside strings) is now not parsed: it renders a tag syntax
  error in its place (`Tag syntax error: Values nested more than 100 levels deep`), through
  `MdErrorInline` inline and `MdError` on its own line, and the rest of the document renders, in a
  Markdown-string partial and in `MdStream` too. In a code block such a tag shows as written, like
  other tag syntax the parser cannot read there, and a fence annotation nested that deep is left
  out (`Markdoc.validate` reports it with the fence). Up to 100 levels parse as before. Data an app passes is not parsed, so the limit does not apply to it,
  but a list nested a few thousand levels deep in it (the `frontmatter` prop, `config.variables`, a
  `transform` hook), read as content, overflowed React's render the same way, and an attribute
  value nested deeper still overflowed Markdoc's renderer: lists nested more than 100 levels
  deep among the children now render as nothing, and an attribute value deeper than 100 levels is
  passed to the component as it is.

### Changed

- A `transform` hook that returns a copy of the tree made through JSON
  (`JSON.parse(JSON.stringify(tree))`) or with a clone that drops prototypes (`structuredClone`, a
  spread of the root) now renders nothing. In 1.7.0 such a copy rendered like the tree, because
  Markdoc's renderer took any object with `$$mdtype: "Tag"` for a tag; tag-shaped data is now inert
  (see Security), so the copy's tags are data. To keep the tags, rebuild each one with
  `new Markdoc.Tag(name, attributes, children)`, or copy the tree with a function that keeps each
  object's prototype. A hook result that is no tag, list, text or number
  (a map such as `{}`, a class instance) renders as nothing too, through `<Md>`, the client `Md`
  and `MdStream`.
- `chartFenceProps` lists `xFormat`, a `ScatterChart`'s number format for its x axis, which is now
  checked like `format`. Under `strictSanitizePolicy` with `chartFenceProps`, the README setup for
  untrusted charts, a `ScatterChart` dropped its `xFormat` as an unknown prop and formatted its x
  axis with the defaults; it now keeps the format. Options `Intl.NumberFormat` rejects are still
  dropped.
- A `style` in a `rendererTheme` slot no longer reaches the element. A slot holds the boolean
  props, `className` and `tag` of its renderer, and TypeScript rejects a `style` in it, but one
  given anyway (built by a function, or from plain JavaScript) reached the element in 1.7.0 on
  every renderer that reads its slot but the table header cell and the code block, which dropped
  it. Now no renderer applies it, and the slots it read keep their boolean props and `className`.
  (`mdInline`, `mdHardbreak` and `mdSoftbreak` are read by no renderer, then or now.) To style the
  elements of one renderer, give the slot a `className`, or set the style in a `transform` hook or
  a custom node.

### Fixed

- Inline code reads left to right again when its first letter is Arabic or Hebrew. With
  @vaneui/ui 1.14 or later, inline code such as `"مرحبا" + name` read right to left inside
  right-to-left text, as `name + "مرحبا"`, because the library's stylesheet sets
  `unicode-bidi: plaintext` on Code, which makes the code take the direction of its first letter
  and ignore its `dir="ltr"`. Inline code now sets `unicode-bidi: isolate` as an inline style next
  to `dir="ltr"`, which wins over that rule, so it reads left to right as 1.7.0 promised, also in
  left-to-right text. A style map that a `transform` hook or a custom node gives the code is kept,
  with the isolation after it; a `style` that is not a map is dropped (see the next entry). Code
  blocks were not affected by the direction of their first letter.
- A `style` that is not a map no longer stops a document from rendering. A `transform` hook or a
  custom node can give any renderer a `style`: a string or a number made React throw, so the whole
  document failed to render, and a list reached the element as indexed keys, which wrote
  `0:color: red` into the server markup and threw in a browser's client render. Code blocks
  dropped a string or a number but passed a list on, and every other renderer, inline code
  included, passed each kind on. Every built-in renderer now drops such a `style`, also when it is
  rendered outside `<Md>`, and keeps a map: on inline code before its isolation, and on a code
  block over the highlighter's background, so a background the map sets wins. A table header cell
  given a style map lost the column width the Markdown set (`{% width="40%" %}`): the width now
  stays unless the map sets one.
- A style map with declarations React cannot apply no longer stops a document from rendering or
  writes junk into it: the map's other declarations are kept, on every built-in renderer and on the
  components of a `vaneui` fence (`style: {width: {toString: 1}}` in YAML) at every sanitize level
  that lets `style` through. Before, an own `hasOwnProperty` key (`{% style={hasOwnProperty: 1} %}`
  on an app's own node) made React's client render throw, and a key made of digits (`{0: "red"}`)
  threw in a browser's client render and wrote `0:red` into the server markup. A declaration whose
  value React cannot write made React throw on the server and in the client, so the whole document
  failed to render, when it was an object such as `{toString: 1}` or a symbol, and was written as
  junk when it was another object or a list (`[object Object]`, `red,blue`), a function (its source
  code), NaN or Infinity (`NaNpx`, `Infinitypx`). Such declarations are now dropped with their keys;
  a string, a finite number, a boolean, `null` and `undefined` are kept as React writes them. A map
  without a prototype, which made React's client render throw, is kept as a copy, and the map given
  is never changed.
- A React element a `transform` hook puts in an attribute value (a prop of an app's own component)
  reaches the component as an element again. Markdoc's renderer copied it key by key: the copy of
  an element built while `<Md>` rendered took React's development-only owner, which leads back
  into the render tree, so a client render overflowed the stack and the whole document rendered
  nothing, and the copy of an element with several children made React warn about keys, in 1.7.0
  too. The element is now created again with its type, key and ref, and a tag among its props or
  children still renders as an element. A built-in renderer's element there (`MdCode`,
  `MdBlockquote`, `MdFence`, also nested in another element) renders as it does on its own, as in
  1.7.0: with the package defaults, no highlighter and no fence parser, while the document's
  `rendererTheme`, `highlight` and fence parser reach the nodes Markdoc renders.
- Tag openers that never close cost less to parse. Markdoc looks for the `%}` of each `{%` up to
  the end of the source, so a document with thousands of openers that never close took time that
  grows with the square of its length: 20,000 lines that each open a tag (`{% a1`) took about as
  long as `Markdoc.parse` on them, over ten seconds, in `<Md>`, `MdStream` and `splitBlocks`, and
  20,000 such openers in one paragraph several seconds, in 1.7.0 too. An opener with no `%}` after
  it is now declined after one search, before Markdoc scans it, which takes those documents about
  a sixth and a fifth of the time `Markdoc.parse` takes. A code block holding such openers costs
  what Markdoc's own scan of its content costs, as before.

## 1.7.0

`2026-12-19`

### Security

- A `vaneui` fence can no longer give a link `rel="opener"`. The fence props passed `rel` through
  at every sanitize level, `untrustedPreset` included, so a fence with `target: _blank` and
  `rel: opener` on a `Link`, `Button` or `Card` opened a page that kept a handle on the reader's
  tab and could send it to another address. The sanitizer now drops the `opener` keyword from
  `rel` in any case and spelling (`REL`, `Rel`, a list, extra whitespace) and keeps the others, so
  the components' own `noopener noreferrer` applies again.

### Added

- `headingAnchors({ prefix })` puts a prefix before every id the transform makes, repeats and
  self-anchors included. Ids were unique within one document only, so a page that showed two
  documents with the same heading (two chat messages with a "Setup" section) gave both
  `id="setup"`, and the second one's anchor link scrolled to the first. Ids a document sets itself
  stay as written.

### Changed

- The default theme of `prismHighlighter()` reads at 4.5:1 or more for every token. It was the
  stock GitHub light theme, whose comments, numbers, at-rules and attribute names were 2.6 to
  2.7:1 on its background and its strings and functions 4.3:1, with namespace prefixes drawn at
  0.7 opacity. The new default keeps the same hues, darkened to 4.75:1 or more, and draws every
  token at full opacity. `prismHighlighter({ theme })` still takes any theme.
- The quote bar of `mdBlockquote` in `defaultRendererTheme` is `borderStart` instead of
  `borderL`, so it sits on the right in a right-to-left document, where it stayed on the left. A
  `rendererTheme` that sets `borderL` keeps the left bar.
- The box that scrolls a Markdown table is a group named "Table" (`role="group"`) instead of a
  region. A region is a landmark, so a page with two tables listed two landmarks of the same
  name.

### Fixed

- Code reads left to right in a right-to-left document. Inline code and code blocks took the page
  direction, so `foo(1, 2);` showed as `;foo(1, 2)` in an Arabic or Hebrew page. Inline code and
  the box that scrolls a code block are now `dir="ltr"`, whatever renders the code; the code
  block card keeps the page direction.
- `MdStream` no longer flashes error cards or half-written keys while a `vaneui` fence streams
  in. Each update rendered the open fence as it stood, so a half-written key or a chart without
  its data yet showed a parse error or a "needs `data`" card that went away a few characters
  later, a child's key still being typed (`- Text succ`) showed as text inside its parent until
  its colon arrived, and a component that was already on screen (an open AccordionItem) was
  replaced. The open fence now keeps its last content that renders (nothing before that) until it
  renders again or closes, and keeps it while its last line has words but no colon yet, since
  those may still become a key; a string in a list shows once its line ends. A closed fence and
  `<Md>` show errors as before. A stream that stops inside a fence keeps that last content.
- A long URL or token in an error card wraps inside the card. The message was bare text in the
  Card, where a token cannot break, so a broken fence that quoted a long URL made a 320px page
  458px wide. The message is now in a `Text`, for every error card: fences, frontmatter, tag
  syntax, missing partials and charts without data.
- The box that scrolls a code block has a name. It was a tab stop with no role and no name; it is
  now a group named after the language ("Code, js", or "Code" without one).
- The README said `DonutChart`, `FunnelChart` and `BarList` fences take `items`; written that way
  they showed an error card. It now says `data`, a list of `label` and `value` pairs, with an
  example.

## 1.6.1

`2026-12-16`

### Fixed

- A long token in inline code no longer widens its paragraph past a phone screen. The `mdCode`
  slot of `defaultRendererTheme` set `breakWords`, which gave the code `overflow-wrap: break-word`
  in place of the `anywhere` of the text around it. With `break-word` the paragraph, which is as
  wide as its content, still grew to the width of the whole token: a guide with
  `document.documentElement.dataset.theme` in a sentence was 363px wide on a 320px screen. The slot
  now sets `breakWords: false`, so the code wraps like the text around it and the token breaks at
  the edge of the column, also where a theme gives `Code` `breakWords` by default.
  `rendererTheme={{ mdCode: { breakWords: true } }}` brings back the old wrapping.
- A table wider than the column can be scrolled from the keyboard. The box that scrolls it was not
  focusable, so on a phone a keyboard user could not reach the columns cut off at the edge. The box
  is now a tab stop, a region named "Table" (`role="region"`, `aria-label="Table"`,
  `tabindex="0"`), in the server markup too: Tab moves to it and the arrow keys scroll the table.
  Every table gets the tab stop, also one that fits its column.

## 1.6.0

`2026-12-14`

Highlighted code blocks are one surface: the code block card takes the highlighter's background,
which `HighlightFn` now carries as `background`.

### Changed

- The package's `author` field names VaneUI with the contact address
  [hello@vaneui.com](mailto:hello@vaneui.com) and https://vaneui.com, so npm and package tools show
  where to write, and the README lists it under Links. The `author` field was empty before.

### Added

- `HighlightFn` takes an optional `background`: the color the highlighted code is drawn on. The
  code block card takes it, and `prismHighlighter` and `shikiHighlighter` set it from their theme.
  A custom engine can set it with `Object.assign(fn, { background: "#0d1117" })`.

### Fixed

- A highlighted code block is one surface. The highlighter painted its theme background on the
  code alone, so the code sat on a second panel inside the padding of the code block card, white
  around gray with the default Prism theme. The card now takes the highlighter's background.
- With `shikiHighlighter`, a language Shiki has not loaded takes the theme's text and background
  colors. Before, it rendered in the page's text color on the card's own background.

## 1.5.0

`2026-12-12`

Charts in Markdown: with `chartsRegistry` from the new `@vaneui/md/charts` entry, a `vaneui` fence
renders the charts of `@vaneui/charts` the way it renders the VaneUI components.

### Added

- `@vaneui/md/charts`: `chartsRegistry` puts the twelve charts of `@vaneui/charts` (`LineChart`,
  `AreaChart`, `BarChart`, `ComboChart`, `ScatterChart`, `DonutChart`, `FunnelChart`, `Heatmap`,
  `Gauge`, `StatusTracker`, `Sparkline`, `BarList`) in `vaneui` fences, with the same shorthand as
  the VaneUI components (`BarChart success pill:` with `x` and `data` in the map). Before, a chart
  name in a fence rendered nothing. The props are checked before a chart renders: rows that are not
  maps are left out, a prop of the wrong shape is dropped, and a chart without its data renders an
  error card instead of stopping the document. `chartFenceProps` lists the chart props for
  `allowedProps` under the untrusted level. `@vaneui/charts` is a new optional peer dependency.

## 1.4.4

`2026-12-02`

Quotes keep the size of the text around them with `@vaneui/ui` 1.8, code blocks scroll instead of
widening the page and inline code wraps with its paragraph. A malformed `vaneui` fence, deeply
nested emphasis and a hundred unclosed block tags no longer stop the render or drop the rest of
the document.

### Changed

- Inline code wraps with its paragraph. It took the one-line default of the `@vaneui/ui` `Code`
  component, so a long code span ran past the edge of a phone screen (553px wide on a 390px page).
  The `mdCode` slot of `defaultRendererTheme` now adds `whitespaceNormal` and `breakWords`; set
  `rendererTheme={{ mdCode: { whitespaceNowrap: true } }}` to keep code spans on one line.

### Fixed

- A quote reads at the size of the text around it with `@vaneui/ui` 1.8. From 1.8 a `Title`,
  `Text` or `List` placed directly in a Card is set at a smaller panel size, and a quote is a
  Card, so a quoted paragraph shrank from 16px to 14px and a quoted `##` heading from 26px to
  20px. The quote's blocks now sit in a `display: contents` wrapper inside the Card: they keep
  the Card's gap and direction and their page sizes.
- A code block no longer widens the page when a line is wider than the block, on a phone for
  example. A fence without a highlighter, and Shiki's output for a language it has loaded, did
  not scroll, so a 390px page became 924px or 1051px wide. Every code block, whatever renders
  it (no highlighter, `prismHighlighter`, `shikiHighlighter` or your own `highlight`), now sits
  in one box that scrolls sideways and takes keyboard focus, and the code inside is laid out at
  least as wide as the box, so a highlighter's background runs under the whole line. The
  `<pre>` of the Prism and Shiki adapters no longer scrolls or takes focus itself, so the block
  is one tab stop.
- A `vaneui` fence whose `style` is not a map (`style: "color: red"`), or whose `className` is
  not text (a map, a list, a number), no longer stops the whole `<Md>` render. React threw on
  the `style` and the components on the `className`, and the fence parser's error handling
  did not cover the render. `style` now passes only as a map and `className` only as text, a
  list joined with spaces; any other value is dropped, with or without a sanitize policy.
- Emphasis nested thousands of levels deep, such as `**` repeated 2,000 times around a word
  (8KB), no longer stops the render with a stack overflow (`RangeError: Maximum call stack size
  exceeded`), also with `untrustedPreset`. Emphasis nested more than 100 levels deep now shows
  as the characters that wrote it (`**`, `_`, `~~`); up to 100 levels parse as before.
- A hundred block tags left open, each alone on its line (`{% a %}`), no longer drop the rest
  of the document. At that nesting level the Markdown tokenizer skipped every line left, with
  no error. A tag that would open the hundredth level is now read as a paragraph, where it ends
  with the paragraph, and the Markdown after it renders. Up to 99 open tags parse as before.
- `headingAnchors({ link: true })` no longer nests a link in a link. A heading that held a
  link, such as `## See the [docs](/docs) page`, had its whole content wrapped in the
  self-anchor, and the browser split the two links apart. Such a heading now gets only its id;
  headings without a link are wrapped as before.

## 1.4.3

`2026-11-22`

A code block from the Prism adapter, or from the Shiki adapter for a language it has not loaded,
takes keyboard focus, so a keyboard user can scroll a wide one.

### Fixed

- A code block rendered by `prismHighlighter`, or by `shikiHighlighter` for a language it has not
  loaded, scrolls sideways when a line is wider than the block, but its `<pre>` could not take
  keyboard focus, so a keyboard user could not scroll it. The `<pre>` now has `tabIndex={0}`, as
  the one Shiki renders for a loaded language already had.

## 1.4.2

`2026-11-21`

Documentation only: the README links to the guide and docs on vaneui.com. The code is the same
as 1.4.1.

### Changed

- The README, which npm shows on the package page, links to the Markdown rendering guide, the
  component docs, installation and `ThemeProvider` pages on vaneui.com. Before, it linked to
  vaneui.com once, from the package name `@vaneui/ui`.

## 1.4.1

`2026-11-19`

The stylesheet entry resolves for TypeScript, so a project on TypeScript 6 or later can import
`@vaneui/md/styles` from a `.ts` or `.tsx` file.

### Fixed

- `import "@vaneui/md/styles"` in a TypeScript file passes the type check on TypeScript 6 and
  later. The stylesheet entry had no type declarations. TypeScript 6 reports a side-effect
  import it cannot resolve as an error (`TS2882`), where earlier versions skipped it unless
  `noUncheckedSideEffectImports` was set. The entry now has a `types` target, an empty module,
  under the `bundler`, `node16` and `nodenext` resolution modes. `@import "@vaneui/md/styles"`
  in a CSS file was not affected and resolves to the same file as before.

## 1.4.0

`2026-11-16`

Fixes from a review of 1.3.0. A `vaneui` fence or Markdoc syntax in untrusted Markdown can no
longer run script or stop the render, `MdStream` renders the same document as `<Md>`, and the
published package installs on older Node releases and resolves its types under TypeScript's
`node16` resolution. Some of the fixes change what existing documents render; those are under
Changed.

### Security

- A `vaneui` fence can no longer render `script`, `iframe`, `style`, `meta`, `base` or `form`
  elements. Before, `tag`, `srcDoc`, `httpEquiv` and `style` went straight to the component,
  with or without a sanitize policy, so `Text: {tag: script}` put a real `<script>` in server
  HTML. `tag` is now honoured only for inert elements, and `dangerouslySetInnerHTML`, `ref`,
  `srcDoc`, `httpEquiv` and every prop whose name starts with `on` are dropped in any spelling.
  No policy switches this off.
- The URL check on fence props reads the scheme the way a browser does. Before, a tab or a
  control character inside or before `javascript:` made the value pass as a relative URL. The
  check now covers every URL-bearing prop (`href`, `src`, `srcSet`, `poster`, `action`,
  `formAction`, `xlinkHref`, `ping`, `cite`, `background`, `data` and the like) in any
  spelling, where it covered five prop names.
- A paragraph with about 100 unclosed inline tags, such as `{% a %}` repeated 101 times, no
  longer hangs `<Md>`, `MdStream` and Markdown-string partials. The Markdoc dependency starts
  at 0.5.11, the first release without the endless loop, and unclosed tags past the 99th in
  one run of inline content stay as text with any Markdoc release.
- `component: constructor` in a fence (or `__proto__`, `valueOf`, `hasOwnProperty`), and a
  variable that holds an object such as `{% $markdoc %}`, no longer crash the render. They
  render nothing.

### Changed

- `strictSanitizePolicy`, and so `untrustedPreset`, is now a prop allow-list. Only the
  `@vaneui/ui` boolean props, `children`, `text`, `href`, `src`, `alt`, `title`, `value`,
  `max`, `aria-*` and a short list of inert attributes pass, with string, number or boolean
  values. `tag`, `style`, `className`, `id` and the props of your own registry components are
  dropped unless the policy lists them in `allowedProps` or `allowedTags`.
- Without a policy, a fence `tag` outside the inert element list (for example `button`,
  `input` or `form`) is dropped, and so is every fence prop whose name starts with `on`,
  including such props of your own registry components. A policy's `allowedTags` can add
  elements that do not run script or embed documents.
- `MdStream` parses and transforms the whole source on every update, and React renders again
  only the top-level blocks whose content changed. Before, it parsed each blank-line chunk by
  itself. For long outputs, update once per animation frame.
- `splitBlocks` and `useMdStream` return the top-level blocks as `<Md>` parses them: a
  whole list, blockquote, table or code fence, or a block tag with its content, each an exact
  slice of the source. Before, they returned the chunks between blank lines.
- `headingAnchors` ids change for headings with inline code, letters outside ASCII or a
  repeated text (see Fixed). A heading with nothing left to slug gets no `id` attribute, and
  repeats of an id a custom `slug` function returns are numbered too. Headings made of ASCII
  letters, digits and punctuation keep their ids.
- A tag left open inside a paragraph, a code fence, a list item or a blockquote ends where
  that container ends. A block tag left open at the top level still takes the rest of the
  document.
- `@markdoc/markdoc` is loaded from the installed dependency. Before, a copy was bundled into
  `dist`, so updating the dependency changed nothing. `dist` is about a fifth of its former
  size.
- The `react` and `react-dom` peer range is `^18.0.0 || ^19.0.0`, the range `@vaneui/ui`
  supports. It also listed 16.8 and 17.
- The package no longer sets `engines`. It was `node: 24.x`, so installing on another Node
  release warned (npm, pnpm) or failed (Yarn classic), although `dist` does not need Node 24.

### Added

- `tagSyntax` prop on `<Md>` and `MdStream`, also a preset field. `false` leaves `{% ... %}`
  in the text as written, for technical or model-written prose that is not meant as Markdoc
  tags. The default is `true`.
- `SanitizePolicy.knownPropsOnly` turns on the prop allow-list, `allowedProps` lets named
  props pass it, and `allowedTags` sets the elements `tag` may take.
- Type declarations for both module systems. Every entry has `import` and `require` conditions
  with their own types (`.d.mts` and `.d.cts`), so the types resolve under `node16` and
  `nodenext` as well as `bundler`. Before, they resolved only under `bundler`.

### Fixed

- `MdStream` renders the same output as `<Md>` for the same source. Before, a loose ordered
  list became several lists that each started at 1, the content of a false `{% if %}` was
  shown, reference links and frontmatter variables stopped working after the first blank
  line, and every chunk had its own wrapper, so the block spacing of `@vaneui/md/styles`
  never applied.
- Tag syntax the parser cannot read, such as `{% foo bar= %}`, renders an error with the
  parser's message. Before, it rendered an empty error card, and inside a paragraph that card
  was a block element in phrasing content.
- An unclosed tag inside a code fence no longer drops every block after the fence, and one
  inside a paragraph, a list item or a blockquote no longer nests the following blocks inside
  an empty copy of it.
- An ordered list keeps its start number: `3. three` renders `<ol start="3">`. Before, every
  ordered list started at 1.
- `headingAnchors` includes the text of inline code in the id, keeps the letters and digits
  of every script (a Cyrillic heading became `-`, a CJK heading an empty id), and numbers
  repeated ids `-1`, `-2` and so on, counting the ids the document sets itself.
- The Prism and Shiki adapters trim the line breaks at the end of a code block in linear
  time. A fence that ended in tens of thousands of blank lines took seconds.

## 1.3.0

`2026-11-11`

`<Md>` renders in React Server Components. The main entry no longer creates or reads React
context, and everything that needs context or hooks moved to a new client entry. Code that
imports the moved names from `@vaneui/md` has to change the import; see "Upgrading from 1.2"
in the README.

### Added

- `@vaneui/md/client`, a client entry built with a `"use client"` banner. Its `Md` inherits a
  parent `RendererThemeContext.Provider` and provides the five contexts to custom renderers,
  and its `createMd` builds on that `Md`.
- `MdRenderContext` type: what `<Md>` resolves once per instance (theme, registry, frontmatter
  parser, highlight hook, sanitize policy) and passes to its own renderers as the `mdContext`
  prop.

### Changed

- `MdStream`, `useMdStream`, `RegistryContext`, `ParserContext`, `HighlightContext`,
  `SanitizeContext` and `RendererThemeContext` are exported from `@vaneui/md/client` and no
  longer from `@vaneui/md`. `splitBlocks` stays on the main entry.
- `Md` and `createMd` from `@vaneui/md` no longer read a `RendererThemeContext.Provider` and
  no longer provide the contexts. Import them from `@vaneui/md/client` to keep both.
- A built-in renderer rendered outside `<Md>`'s own output (inside a custom component, or
  through the `vaneui` fence registry) renders with `defaultRendererTheme`, no highlighter and
  no fence parser.

## 1.2.3

`2026-10-31`

Requires `@vaneui/ui` 1.5.0.

## 1.2.2

`2026-10-29`

Requires `@vaneui/ui` 1.4.6.

## 1.2.1

`2026-10-29`

Requires `@vaneui/ui` 1.4.5.

### Added

- `Progress` in the default registry, so `vaneui` fences can render it.

### Changed

- The package is licensed under MIT and ships a `LICENSE` file. It said ISC before.

## 1.2.0

`2026-10-11`

Markdown includes at load time and partials at render time.

### Added

- `@vaneui/md/include`, a Node-only entry. `resolveIncludes` and `resolveIncludesAsync` expand
  block-level `{% include "file.md" %}` tags in raw Markdown before `<Md>` renders it. Paths
  resolve relative to the including file, must stay inside a root directory and end in a
  Markdown extension. Failures raise an `IncludeError` with a code, unless `onError` supplies
  replacement text.
- `config.partials` (Markdown strings or parsed ASTs) for the `{% partial file="name" /%}`
  tag. A missing partial, a cycle, nesting deeper than 16 or more than 1000 partial tags in
  one render shows an error in place instead of throwing. Presets can contribute partials.
- `MdErrorInline` renderer and its `mdErrorInline` theme slot, for errors inside a paragraph
  or another inline position.

### Fixed

- An `{% include %}` tag that reaches `<Md>` unexpanded renders an error that points at
  `resolveIncludes`. Before, it swallowed the rest of the page.

## 1.1.2

`2026-10-11`

Requires `@vaneui/ui` 1.4.4.

## 1.1.1

`2026-09-30`

Requires `@vaneui/ui` 1.4.3.

## 1.1.0

`2026-08-18`

Requires `@vaneui/ui` 1.1.0.

### Added

- `Alert` and `Spinner` in the default registry, so `vaneui` fences can render them.

## 1.0.0

`2026-08-16`

First release on the 1.0.0 line shared with `@vaneui/ui`. Requires the stable `@vaneui/ui`
1.0.0 instead of a prerelease.
