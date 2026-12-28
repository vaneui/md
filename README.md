<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme-banner-dark.png">
  <img alt="VaneUI md: Markdown rendered as VaneUI components. A heading, a paragraph, a list and a vaneui fence with Alert success on the left; on the right the card they render: a Title, a Text with bold and inline code, a List and a success Alert." src=".github/assets/readme-banner-light.png">
</picture>

# @vaneui/md

[![npm version](https://img.shields.io/npm/v/%40vaneui/md.svg?style=flat)](https://www.npmjs.com/package/@vaneui/md)
[![tests](https://img.shields.io/github/actions/workflow/status/vaneui/md/npm-publish.yml?branch=main&label=tests&style=flat)](https://github.com/vaneui/md/actions/workflows/npm-publish.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg?style=flat)](https://github.com/vaneui/md/blob/main/LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg?style=flat)](https://www.typescriptlang.org/)
[![VaneUI](https://img.shields.io/npm/v/%40vaneui/ui.svg?style=flat&label=%40vaneui%2Fui)](https://www.npmjs.com/package/@vaneui/ui)

A React Markdown renderer that parses Markdown with Markdoc and renders every node as a [`@vaneui/ui`](https://vaneui.com) component (`# heading` becomes `Title`, `> quote` becomes `Card`, `` `code` `` becomes `Code`, and so on).

`@vaneui/ui` is a peer dependency; this package does not render standalone.

**[Guide](https://vaneui.com/docs/getting-started/markdown)** · **[VaneUI docs](https://vaneui.com/docs)** · **[Installation](https://vaneui.com/docs/getting-started/installation)** · **[vaneui.com](https://vaneui.com)**

## Installation

```bash
npm install @vaneui/md @vaneui/ui
```

`yaml` is an optional peer dependency, needed only if you use the frontmatter parser or `vaneui` fences (see below).

## Basic usage

```tsx
import { Md } from "@vaneui/md";

export default function Page() {
  return (
    <Md
      content={`
# Hello world

This is a **Markdown** document rendered with VaneUI components.

- Item one
- Item two

> A blockquote.
`}
    />
  );
}
```

The host app must wrap this content in `@vaneui/ui`'s `ThemeProvider` and import one `@vaneui/ui` stylesheet (`import "@vaneui/ui/css"`), otherwise the output renders unstyled. [Installation](https://vaneui.com/docs/getting-started/installation) on vaneui.com covers the prebuilt stylesheet and the Tailwind v4 setup.

To get the document prose rhythm, import the styles once in your app (alongside your `@vaneui/ui` CSS):

```ts
import "@vaneui/md/styles";
```

## Server Components

`<Md>` from `@vaneui/md` uses no React context and no hooks, so it renders inside React Server Components. Markdown known at build time is parsed on the server, and Markdoc and `@vaneui/md` stay out of the browser bundle. `@vaneui/ui` components still render as client components.

```tsx
// app/blog/[slug]/page.tsx: a server component, no "use client"
import { Md } from "@vaneui/md";

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const content = await loadPost((await params).slug);
  return <Md content={content} />;
}
```

`<Md>` resolves its theme, highlighter, registry, frontmatter parser and sanitize policy once per instance and passes them to its own renderers as an `mdContext` prop. Custom components in `config.components` do not receive that prop. A built-in renderer such as `MdFence` rendered inside a custom component, or listed in the `vaneui` fence registry, therefore renders with `defaultRendererTheme`, no highlighter and no fence parser.

`@vaneui/md/client` is the client entry (built with a `"use client"` banner). Its `Md` inherits a parent `RendererThemeContext.Provider` and provides the five React contexts (`RegistryContext`, `ParserContext`, `HighlightContext`, `SanitizeContext`, `RendererThemeContext`) to custom renderers that read them. Its `createMd` builds on that `Md`. `MdStream` and `useMdStream` live there too.

## Props

| Prop | Type | Description |
|---|---|---|
| `content` | `string` | The Markdown source to render. Required. |
| `frontmatter` | `Record<string, unknown>` | Pre-parsed frontmatter. Wins over `parseFrontmatter`. Exposed in Markdown as `$markdoc.frontmatter`. |
| `parseFrontmatter` | `(raw: string) => Record<string, unknown>` | Parser for the raw YAML between `---` markers. Also parses `vaneui` fences. Throwing routes to an inline error. |
| `components` | `Record<string, React.ComponentType>` | String to component map used to resolve names in `vaneui` fences. Use `defaultRegistry` from `@vaneui/md/registry`, or supply your own. |
| `rendererTheme` | `MdRendererTheme` | Per-renderer visual defaults (one slot per `Md*` renderer). |
| `config` | `MdConfig` | Override Markdoc `nodes`, `components`, `tags`, `functions`, or `variables`, and register named `partials` for the `{% partial %}` tag. |
| `tagSyntax` | `boolean` | `false` leaves `{% ... %}` in the text as written instead of reading it as Markdoc tags. Default `true`. See [Tag syntax in the content](#tag-syntax-in-the-content). |

## Frontmatter

`<Md>` does not parse YAML by default. Pass already-parsed data via `frontmatter`, or a parser via `parseFrontmatter`. Both expose data at `$markdoc.frontmatter` for interpolation. The raw string is always available at `$markdoc.frontmatterRaw`.

```tsx
import { Md } from "@vaneui/md";
import { parseYamlFrontmatter } from "@vaneui/md/yaml";

// Auto-parse YAML
<Md content={md} parseFrontmatter={parseYamlFrontmatter} />

// Bring your own parser
<Md content={md} parseFrontmatter={(raw) => myParser(raw)} />

// Pre-parsed (skips parseFrontmatter)
<Md content={md} frontmatter={{ title: "Hello" }} />
```

Resolution order: `frontmatter` prop, then `parseFrontmatter(rawFrontmatter)`, then `undefined`. Malformed YAML renders an inline error above the body and never throws.

A value the document reads as content (`{% $markdoc.frontmatter.title %}`) renders as text when it is a string or a number, and a list renders its items. A map, and a value React cannot show as text, renders as nothing: a date, a set, a map object (YAML's `!!timestamp`, `!!set` and `!!omap` give these), a URL, a promise or an instance of your own class. Pass a date as text (`"2026-12-21"`) to show it. Read as an attribute of a built-in renderer (`{% id=$markdoc.frontmatter.date %}`), such a value is dropped.

## Including other files

`@vaneui/md/include` expands include tags in Markdown source text before it reaches `<Md>`, so one `.md` file can pull in another by relative path (similar to GitBook includes or VitePress `<!--@include: -->`). It reads from the file system, so it is Node only: run it on the server or in a build step, never in the browser. Because the expansion happens on the raw text, everything else that reads that text (a table of contents, a search index, `llms.txt`, demo extraction) sees the full page too.

```md
# Guide

{% include "parts/intro.md" %}

{% include file="/shared/footer.md" /%}
```

```tsx
import { readFileSync } from "node:fs";
import { Md } from "@vaneui/md";
import { resolveIncludes } from "@vaneui/md/include";

const filePath = "docs/guide/page.md";
const content = resolveIncludes(readFileSync(filePath, "utf8"), {
  filePath,      // relative includes resolve against this file's directory
  root: "docs",  // includes must stay inside this directory
});

<Md content={content} />
```

How it works:

- A tag must be alone on its line. Indentation and blockquote markers (`> `, nested `> > `) before it are fine; a tag with anything else on its line, such as a list marker (`- {% include "x.md" %}`), is left untouched. These forms are recognized, with double or single quotes: `{% include "x.md" %}`, `{% include "x.md" /%}`, `{% include file="x.md" %}` and `{% include file="x.md" /%}`.
- Inline tags, other tags (Markdoc's render-time `{% partial %}` tag is left alone) and anything inside a fenced code block are not touched, so docs can still show the syntax itself. Fences are found the way Markdoc reads them, inside blockquotes and list items too: a fence indented 4 or more columns is text, `2.` cannot start a list in the middle of a paragraph, and a fence ends with the list item or blockquote it is in. Tables, link reference definitions and tags spanning several lines are read as plain paragraph text, a tab after a second `>` on a line is measured from the line start (markdown-it measures it from the enclosing blockquote), and a file that starts with a blockquote whose first line is `---` has frontmatter to Markdoc, up to the next `---` in that blockquote, so in such rare input a fence can be found where Markdoc sees none, or the other way round.
- Relative paths resolve against the file containing the tag, including inside nested includes. A leading `/` (or `\`) resolves from `root`.
- Every include must resolve inside `root`, and only `.md`, `.mdoc` and `.markdown` files can be included unless you change `extensions`, so a tag like `{% include "/.env" %}` cannot inline a secret. With the default reader, symlinks are resolved: the real path of each include must be inside the real path of `root`, a loop through a symlink is reported as a cycle, and the file is read from the real path that was checked.
- An included file loses its frontmatter, BOM and trailing newlines. Each of its lines gets the tag's prefix, so an include inside a list item stays in that item and an include in a blockquote stays in the quote. Empty lines get the prefix without trailing spaces (`>` in a blockquote) so the quote stays continuous.
- Under a prefix, tabs in an included line's container markers and indentation become spaces (tab stop 4), so its lists and blocks keep their shape; tabs in fenced code are kept as written. The one exception is a code line that looks like a closing fence but is indented 4 or more columns: its indentation is written as spaces, since that is what keeps it code. After a prefix ending in `>`, a line that starts with whitespace gets one extra space, because Markdown reads the first space after `>` as part of the marker.
- If an included file ends inside an unclosed code fence, a closing fence is added, so the rest of the page does not turn into code.
- The entry file loses its BOM and keeps its own frontmatter as written; tags inside that frontmatter are not expanded.
- An empty included file removes the tag line entirely.
- A file included several times is read once per call.
- The result always uses LF line endings.

| Option | Description |
|---|---|
| `filePath` | Path of the file `source` was read from. Required. |
| `root` | Includes must resolve to files inside this directory, and a leading `/` or `\` resolves from here. Default: `process.cwd()`. |
| `maxDepth` | Maximum nesting depth, where the entry file is depth 0. Default: `16`. |
| `maxIncludes` | Maximum number of successful includes in one call, counting a file each time it is included. Stops include trees that fan out exponentially. Default: `1000`. |
| `maxOutputLength` | Maximum length of the result, in characters. The source's own text counts from the start and each included line counts, with its prefix, as it is added, so the include that would make the result longer raises a `"limit"` error before the long text is built. That error is always thrown, without calling `onError`. A source with no includes is returned whatever its length. Default: `10_000_000`. |
| `extensions` | Extensions an include may target, compared case-insensitively. `false` allows any file. Default: `[".md", ".mdoc", ".markdown"]`. |
| `checkRealPaths` | Resolve symlinks and check real paths as described above. Default: `true` with the default reader, `false` with a custom `readFile`. Set it to `true` when your `readFile` wraps the file system (a cache, for example) to keep the symlink check. |
| `readFile` | `(absolutePath) => string`. Default: read UTF-8 from disk. Supply one to serve virtual files; throw an error with `code: "ENOENT"` for a missing file. |
| `onError` | `(error: IncludeError) => string`. The returned text replaces the failed tag (prefixed like included content; `""` removes the line). It must return a string synchronously; anything else, a promise included, throws a `TypeError`. Default: throw the error. |
| `onInclude` | `(absolutePath, fromPath) => void`. Called each time a file is included, in document order, for example to collect dependencies for a file watcher or a cache key. It is not called for an include that fails, such as a missing target; `error.file` in `onError` gives that path, so a watcher can still pick up the file once it is created. |

Failures raise an `IncludeError` with a `code` (`"not-found"`, `"cycle"`, `"max-depth"`, `"limit"`, `"outside-root"`, `"extension"` or `"read-failed"`), the `target` as written, the resolved `file`, the including file `from`, the 1-based `line` and the include `chain`. Messages name the tag and its location, for example `Include "parts/x.md" not found (in guide/page.md:12)`, `Include cycle: a.md -> b.md -> a.md (in b.md:3)` or `Include "parts/x.md" exceeds the output limit of 10000000 characters (in guide/page.md:12)`. An error thrown by `onError` or `onInclude` propagates unchanged. `instanceof IncludeError` also recognizes errors from the other build (CommonJS or ES module) of the package, should both be loaded: it accepts an `Error` whose own `Symbol.for("@vaneui/md/IncludeError")` property is `true`, read without calling a getter, and returns `false` rather than throwing for a revoked `Proxy`.

Invalid options throw before any file is read: a `TypeError` for a wrong type (for example a non-string `source` or an empty `filePath`) and a `RangeError` for a negative or `NaN` `maxDepth`, `maxIncludes` or `maxOutputLength`.

`resolveIncludesAsync` takes the same options and reads files asynchronously (its `readFile` may return a promise):

```ts
import { readFile } from "node:fs/promises";
import { resolveIncludesAsync } from "@vaneui/md/include";

const file = "docs/guide/page.md";
const dependencies = new Set<string>();
const content = await resolveIncludesAsync(await readFile(file, "utf8"), {
  filePath: file,
  root: "docs",
  onInclude: (path) => dependencies.add(path),
  onError: (error) => {
    if (error.file) dependencies.add(error.file); // rebuild once a missing file appears
    return `> Missing include: ${error.target}`;
  },
});
```

## The `vaneui` fence

A fenced code block tagged `vaneui` is parsed as YAML and rendered as a real VaneUI component tree at that spot in the document. No JSX and no build step are involved. Two things must be supplied to `<Md>`: `parseFrontmatter` (the YAML parser) and `components` (the name-to-component registry).

```tsx
import { Md } from "@vaneui/md";
import { parseYamlFrontmatter } from "@vaneui/md/yaml";
import { defaultRegistry } from "@vaneui/md/registry";

<Md
  content={source}
  parseFrontmatter={parseYamlFrontmatter}
  components={defaultRegistry}
/>
```

### Shorthand form

The component name and boolean flags go in the YAML key. The flags are the component's own props, listed on its page in the [VaneUI docs](https://vaneui.com/docs). The value is read by shape.

````md
```vaneui
Card primary filled:
  - Title xl: Welcome
  - Text: Everything you need to ship.
```
````

| Value shape | Becomes |
|---|---|
| empty | leaf with no children |
| string | `children` |
| list | `children` (expanded recursively) |
| map | props (`href`, `src`, explicit `children`, and so on) |

For non-boolean props, use the map form:

````md
```vaneui
Button primary filled:
  href: /get-started
  text: Get started
```
````

Component names must start with an uppercase letter. That is how a component spec is told apart from a plain prop map, so lowercase keys are left as data.

### Verbose form

Both forms compose in the same tree. Use the verbose form when you want the explicit `component` key.

````md
```vaneui
component: Card
primary: true
children:
  - component: Title
    xl: true
    text: Welcome
```
````

### Registry safety

`defaultRegistry` (`@vaneui/md/registry`) is a curated allowlist of presentational components. A name not in the registry renders nothing rather than throwing, and stateful or callback components (modals, popups, inputs, and similar) are excluded. Supply your own map to widen or narrow the set. Recursion is capped to keep deeply nested specs bounded. The props a fence passes are checked as well: see [Safe rendering of untrusted content](#safe-rendering-of-untrusted-content).

### Charts in a fence

`@vaneui/md/charts` exports `chartsRegistry`, the twelve charts of [`@vaneui/charts`](https://github.com/vaneui/charts) (`LineChart`, `AreaChart`, `BarChart`, `ComboChart`, `ScatterChart`, `DonutChart`, `FunnelChart`, `Heatmap`, `Gauge`, `StatusTracker`, `Sparkline`, `BarList`) as fence components. Install `@vaneui/charts`, import its stylesheet next to the VaneUI one and add the charts to the registry:

```tsx
import "@vaneui/charts/css";
import { defaultRegistry } from "@vaneui/md/registry";
import { chartsRegistry } from "@vaneui/md/charts";

<Md
  content={source}
  parseFrontmatter={parseYamlFrontmatter}
  components={{ ...defaultRegistry, ...chartsRegistry }}
/>
```

A chart takes its boolean props in the key and its data in the map, like any other fence component, and can sit inside a `Card` or a `Col`:

````md
```vaneui
Card:
  - Title: Monthly revenue
  - BarChart success pill:
      x: month
      format: { style: currency, currency: USD, notation: compact }
      data:
        - { month: Jan, revenue: 18200 }
        - { month: Feb, revenue: 21400 }
        - { month: Mar, revenue: 24900 }
```
````

`DonutChart`, `FunnelChart` and `BarList` take their slices as `data`, a list of `label` and `value` pairs:

````md
```vaneui
DonutChart:
  aria-label: Plans
  data:
    - { label: Pro, value: 54 }
    - { label: Team, value: 28 }
```
````

The fence takes the data props of each chart (`data`, `x`, `y`, `series`, `bars`, `lines`, `columns`, `value`, `label`, `group`, `size`), `format` as `Intl.NumberFormat` options (and `xFormat` for the x axis of a `ScatterChart`), `locale`, `timeZone`, `min`, `max`, `height`, `highlight`, `referenceLines`, `referenceRanges` and `strings`. Functions (`format` as a function, `onValueClick`, `renderTooltip`) cannot be written in YAML. The props are checked before the chart renders, so a mistake in a fence never stops the document: rows that are not maps are left out, a label cell that is a map or a list (in the `x` column of the x/y charts, the `label` and `group` columns of a `ScatterChart`, the `y` column of a `Heatmap`) counts as missing, as in a row without that cell, a prop of the wrong shape (a `format` or `xFormat` that `Intl.NumberFormat` rejects, an unknown locale, a colour that is not a plain CSS colour, an `aria-label` that is not text) is dropped and the chart's default applies, and a chart without the data it needs (`x` and `data` for the x/y charts, `data` as a list of `label` and `value` pairs for `DonutChart`, `FunnelChart` and `BarList`) renders an error card in its place. The entries hold no hooks, so `chartsRegistry` works with the main `Md` in a Server Component; the charts are client components.

With the untrusted level (`untrustedPreset` or `strictSanitizePolicy`), the fence passes only the boolean props, so a chart loses its data and shows the error card. Add the chart props to the policy with `chartFenceProps`; they are checked as above:

```tsx
import { strictSanitizePolicy } from "@vaneui/md";
import { chartFenceProps } from "@vaneui/md/charts";

<Md
  content={userMarkdown}
  sanitize={{ ...strictSanitizePolicy, allowedProps: [...chartFenceProps] }}
  components={{ ...defaultRegistry, ...chartsRegistry }}
  parseFrontmatter={parseYamlFrontmatter}
/>
```

## Per-renderer visual defaults: `rendererTheme`

Each `Md*` renderer has a slot in `MdRendererTheme`. A slot holds boolean props that the renderer spreads onto its underlying VaneUI element, so two renderers that share a primitive (for example `MdBlockquote` and `MdFence` both render `Card`) can be styled independently.

```tsx
<Md
  content={md}
  rendererTheme={{
    mdBlockquote: { primary: true },   // appearance only, keeps the quote bar
    mdCode:       { success: true },
    mdFence:      { tertiary: true },  // code-block wrapper, separate from blockquote
  }}
/>
```

Slot keys mirror the renderer file names (`MdBlockquote` -> `mdBlockquote`, `MdFence` -> `mdFence`). To share a theme across instances, pass the same object, or bake it into a component with `createMd().use({ rendererTheme })`.

In client components, `Md` from `@vaneui/md/client` also inherits an outer `RendererThemeContext.Provider` (from the same entry). The `rendererTheme` prop wins over the provider. `Md` from `@vaneui/md` ignores the provider.

The merge is group-aware for VaneUI's mutually-exclusive categories (size, appearance, variant, shape, border, and so on): setting any key in a group drops the package defaults for that group, so your intent wins over the built-in defaults.

`rendererTheme` styles only what the Markdown renders. To change a component everywhere in the app (every `Card`, not only Markdown code blocks), set its defaults with `@vaneui/ui`'s `ThemeProvider`: see [Using ThemeProvider](https://vaneui.com/docs/customization/using-theme-provider).

## Customizing renderers: `config`

Override any part of the default configuration. The merge is shallow per key.

```tsx
<Md
  content={md}
  config={{
    components: { MdHeading: CustomHeading },  // swap a renderer
    nodes: { fence: customFenceNode },          // change a node's Markdoc config
    tags: { callout: calloutTag },              // add a Markdoc {% callout %} tag
  }}
/>
```

`config` accepts `nodes`, `components`, `tags`, `functions`, `variables`, and `partials` (see [Partials](#partials)), all passed through to Markdoc.

## Partials

Markdoc's `{% partial %}` tag reuses a named snippet. Register snippets under `config.partials`, keyed by the name the tag's `file` attribute uses. A value can be Markdown source, a document from `Markdoc.parse`, or an array of parsed documents rendered in order.

```tsx
const partials = {
  "support.md": "Questions? Ask in **{% $channel %}**.",
};

<Md
  content={'# Setup\n\n{% partial file="support.md" variables={channel: "#help"} /%}'}
  config={{ partials }}
/>
```

A Markdown source is parsed the first time a render uses it and kept in a small cache shared by all renders (the 100 most recently used sources, up to 2,000,000 characters of source in total), so re-renders and `MdStream` updates do not parse an unchanged partial again. A source over 250,000 characters is parsed on every render instead of being cached. Rendering never modifies a parsed partial, so the same AST can be shared across renders and pages.

A partial renders with the page's variables (including `$markdoc.frontmatter`) plus anything passed in its `variables` attribute, and it can use other partials, itself included. Recursion works while the variables change, for example a navigation tree guarded by `{% if %}`:

```md
{% $node.title %}

{% if $node.child %}
{% partial file="nav.md" variables={node: $node.child} /%}
{% /if %}
```

Unlike Markdoc's built-in tag, a missing name renders an error instead of nothing, and a partial that comes back with the same variables while it is still rendering, directly or through other partials, renders an error naming the cycle (for example `Partial cycle: a.md -> b.md -> a.md`). Variables count as the same when their content is equal: arrays and plain objects compare by value, even when they link back to themselves (tree nodes that point to their parent), and anything else compares by identity. Any other nesting is capped at 16 levels.

One render handles at most 1000 partial tags, counting the ones that render an error, so a partial that uses itself more than once cannot multiply into millions of renders within those 16 levels. The first tag over the limit renders an error and later partial tags render nothing.

All of these errors render in place instead of throwing, and the rest of the page still renders.

Where Markdoc parses the tag as inline (next to text in a paragraph, heading, table cell or list item, or in link text), a partial contributes the inline content of its paragraphs, so `Built with {% partial file="brand.md" /%}.` stays a single paragraph. A partial with other block content (a list, a heading, a code block) used inline renders an error instead. A tag alone on its line, in a list item too, renders the partial in full.

Links cannot nest, so in link text such as `[see {% partial file="name.md" /%}](/docs)` a partial whose content has a Markdown link renders an error instead. The default `link` node marks link text for this check; a `config.nodes.link` override keeps it as long as it spreads `defaultNodesConfig.link`.

Errors render through `MdError`, a card styled by `rendererTheme.mdError`. Errors where the tag is inline render through `MdErrorInline`, a `<span>` styled by `rendererTheme.mdErrorInline`, so the DOM stays valid. Swap either one in `config.components`.

`partial` and `include` never take children. `<Md>` parses `{% partial file="a.md" %}` as if it were written `{% partial file="a.md" /%}` and ignores closing `{% /partial %}` and `{% /include %}` tags, so neither tag can swallow the content after it. The rule applies only while these tags are the library's own: a `partial` or `include` tag you pass in `config.tags` or through a preset parses with Markdoc's normal rules.

`Markdoc.validate(ast, { tags: defaultTagsConfig, partials })` reports a `file` that is not in `partials`, as Markdoc's built-in tag does, and a `file` that is not a string (`file={a: 1}`, a list, a number) as an `attribute-type-invalid` error naming its type, never its value.

Presets can contribute `partials` as well. An explicit `config.partials` entry wins over a preset entry with the same name.

Partials are named snippets you hand to `<Md>`, which never reads files. To pull in another file by relative path, as with GitBook's `{% include "../shared/note.md" %}`, expand includes before rendering with `resolveIncludes` from `@vaneui/md/include` (see [Including other files](#including-other-files)). Include syntax that reaches `<Md>` unexpanded renders an error pointing there, and the content after it still renders.

Both tags are ordinary Markdoc tag schemas, exported together as `defaultTagsConfig`. Pass your own `partial` or `include` in `config.tags` to replace either one.

## Tag syntax in the content

Markdoc reads `{% ... %}` in the content as a tag, a variable, a function call or an annotation. Text from other sources often contains the same characters for other reasons: template code such as `{% for item in items %}` in technical writing, or in model output.

Syntax the parser cannot read renders an error in place, with the parser's message, and the rest of the page still renders:

- Inside a paragraph, a heading, a table cell, a list item or link text it renders through `MdErrorInline`, a `<span>`, so the paragraph stays valid HTML.
- On its own line it renders through `MdError`, a card.

A tag whose values nest more than 100 levels deep, counting lists, maps and function calls outside strings (`{% id=[[[...]]] %}`, `{% not(not(...)) %}`), is not parsed: it renders the same error in place, `Tag syntax error: Values nested more than 100 levels deep`, inline or on its own line. Markdoc parses and resolves those values by recursion, and a few thousand levels overflowed the call stack, so the whole document failed to render. In a code block such a tag shows as written, like other tag syntax the parser cannot read there, and a fence annotation nested that deep is left out. The limit is for Markdown: data your app passes (the `frontmatter` prop, `config.variables`, a `transform` hook) is not parsed, and lists in it nested more than 100 levels deep render as nothing where the document reads them as content.

A tag that is never closed ends where its paragraph, list item or blockquote ends, so `{% endfor %}` in a sentence (which Markdoc reads as the opening of a tag named `endfor`) no longer pulls the blocks after it into the paragraph. `Markdoc.validate` reports it as `missing-closing` on the tag. A block tag left open at the top level still takes the rest of the document.

To render such text as written, turn tag syntax off:

```tsx
<Md content={text} tagSyntax={false} />
```

With `tagSyntax={false}` every `{% ... %}` stays in the text. No tag, variable, function, annotation or partial is read, so the content cannot reach anything in `config.tags`, `config.functions`, `config.variables` or `config.partials`, and cannot set an `id` or a class with an annotation. Markdown itself, frontmatter, code fences and `vaneui` fences work as before. The default is `true`, and a preset can set it: `createMd().use({ tagSyntax: false })`. `parseMarkdown(source, { tagSyntax: false })` does the same for code that parses on its own.

## Syntax highlighting

Code fences render as a plain `<pre>` by default. Pass a `highlight` hook to render highlighted code. Two engines ship as optional subpaths; install the one you use.

```tsx
import { Md } from "@vaneui/md";
import { prismHighlighter } from "@vaneui/md/prism";

<Md content={md} highlight={prismHighlighter()} />
```

Its default theme is a light GitHub-style theme whose token colors read at 4.5:1 or more on its background (WCAG AA). `prismHighlighter({ theme })` takes any prism-react-renderer theme instead; check the contrast of the one you pick.

Shiki uses a synchronous core, so you import the languages and themes you need and pass them in:

```tsx
import { shikiHighlighter } from "@vaneui/md/shiki";
import tsx from "shiki/langs/tsx.mjs";
import githubDark from "shiki/themes/github-dark.mjs";

<Md content={md} highlight={shikiHighlighter({ langs: [tsx], themes: [githubDark] })} />
```

The hook signature is `(code, language, meta?) => ReactNode`, so any function of that shape works as a custom engine.

The code block card takes the highlighter's background, so the highlighted code fills one surface and its colors keep the contrast the theme was made for. `prismHighlighter` and `shikiHighlighter` set it from their theme. A custom engine returns its result synchronously, because `renderToString` fails on a promise. One that paints a background of its own sets it as `background` on the function:

```tsx
const highlight = Object.assign((code: string) => <MyCode code={code} />, { background: "#0d1117" });
```

`prism-react-renderer` bundles a fixed set of languages, and `bash` is not one of them: a `bash` fence renders in the theme's plain color. To add a grammar, load it from `prismjs` onto the `Prism` instance `prism-react-renderer` exports, as its documentation shows. Set `globalThis.Prism` to that instance in one module, then import `prismjs/components/prism-bash` after it.

Whatever renders the code, the code block puts it in one focusable box that scrolls sideways, so a line wider than the block (on a phone, say) scrolls there instead of widening the page, and a keyboard user can scroll it. The box is a group named after the language ("Code, js", or "Code" without one), so the screen reader says where the focus is; Markdown tables scroll in a group named "Table" the same way. The code is laid out at least as wide as that box, so a background the highlighter sets runs under the whole line. A custom engine does not need to make its own output scroll or take focus.

## Presets and createMd()

A preset bundles renderer configuration: `nodes`, `tags`, `functions`, `variables`, `partials`, renderer swaps (`components`), vaneui-fence allowlist entries (`registry`), `rendererTheme`, `highlight`, `transform`, `sanitize`, and co-shipped `styles`. Compose presets with `createMd().use(...)`:

```tsx
import { createMd } from "@vaneui/md";
import { shikiPreset } from "@vaneui/md/shiki";

const Doc = createMd().use(shikiPreset({ langs, themes }));
<Doc content={md} />
```

Or fold presets on a single render with the `presets` prop:

```tsx
<Md content={md} presets={[shikiPreset({ langs, themes })]} />
```

Presets merge left to right. Two presets that define the same `tags`, `components`, `functions`, `partials`, or `registry` key log a development warning and the last one wins. Explicit `<Md>` props win over preset-supplied values.

## Safe rendering of untrusted content

A `vaneui` fence resolves component names through the registry allowlist, and the props it passes go through two levels of checks.

### The floor, always on

With or without a policy, a fence cannot run script or inject markup:

- `tag`, and `as`, its new name in `@vaneui/ui`, are honoured only for inert elements: text, heading, list, sectioning, table and phrasing elements such as `section`, `h2`, `li` or `span`. Any other value is dropped, so `script`, `style`, `iframe`, `object`, `embed`, `link`, `meta`, `base`, `form`, form controls, `template`, `svg` and `math` never render through either. When a fence sets both, each is checked on its own. A `@vaneui/ui` version that does not know `as` writes it as an attribute, so use `tag` there.
- `dangerouslySetInnerHTML`, `ref`, `srcDoc`, `httpEquiv` and every prop whose name starts with `on` are dropped, in any spelling (`srcdoc`, `ONCLICK`, `http-equiv`).
- `javascript:`, `vbscript:` and non-image `data:` URLs are dropped from every URL-bearing prop (`href`, `src`, `srcSet`, `poster`, `action`, `formAction`, `xlinkHref`, `ping`, `cite`, `background`, `data` and the like). The scheme is read the way a browser reads it, ignoring control characters and whitespace, so `java<Tab>script:` is caught too.
- `style` passes only as a map and `className` only as text (a list is joined with spaces), so a fence such as `style: "color: red"` cannot stop the render.
- `rel` loses the `opener` keyword, in any case. A link that opens in a new tab with `rel: opener` would give the opened page a handle on the reader's tab, which it could send to another address.
- A value that cannot be turned into text is dropped: a map whose `toString` is not a function (`title: {toString: 1}`), a list holding one, and a list nested more than 100 deep. React throws on such a value, which stopped the whole document from rendering. The check reads the value and never calls a function it holds.
- An `id` keys the component's element only when it is a string or a finite number. Any other `id` (a map, a list, a boolean) is neither the key nor passed to the component, at every level.
- On the `@vaneui/ui` components of `defaultRegistry`, a `theme` is dropped, whatever its value (`theme: dark`): each of them renders through the theme it is given in place of the one from its `ThemeProvider`, and threw on any value YAML can hold. A prop they render as content, a `ListItem`'s `icon` and a `Blockquote`'s `cite`, is dropped when it holds a map or a list holding one, which React cannot render; text and numbers stay. These components are known by identity, under any name and in a registry you build from `defaultRegistry`; your own components (also one you register under the name of a default one) get `theme`, `icon` and `cite` as given. A registry built straight from `@vaneui/ui` components, in an app that never loads `@vaneui/md/registry`, still passes `theme`, `icon` and `cite` on (and `theme: dark` then stops the document), so spread `defaultRegistry` into your registry instead of listing those components yourself.

Every other prop passes at this level, including `className`, `id`, `style` objects, plain maps and lists (`config: {dense: true}`, a chart's `data`) and the props of your own registry components. That suits documents you write yourself. It is not enough for content from users or a model: a fence can still restyle or reposition a component, set ids, and pass any prop a registry component accepts.

### The untrusted level

For user- or AI-authored content, use `untrustedPreset` (or pass `strictSanitizePolicy` as the `sanitize` prop):

```tsx
import { Md, untrustedPreset } from "@vaneui/md";

<Md content={userMarkdown} presets={[untrustedPreset]} parseFrontmatter={parseYamlFrontmatter} components={registry} />
```

It turns on a prop allow-list. Only these props pass, with string, number or boolean values:

- the boolean props of `@vaneui/ui` (`primary`, `lg`, `filled`, and so on)
- `children` and `text`
- `href`, `src`, `alt`, `title`, `value`, `max` and `aria-*`
- `colSpan`, `rowSpan`, `scope`, `width`, `height`, `target` (`_blank`, `_self`, `_parent` or `_top` only), `rel`, `start`, `reversed`, `lang`, `dir`
- `external`, `active`, `polite` and `loading`, the functional booleans of the default registry components

`tag`, `as`, `style`, `className`, `id` and every other prop are dropped, including the props of your own registry components. URL props accept only `http:`, `https:`, `mailto:`, `tel:` and relative URLs.

### `SanitizePolicy`

| Field | Effect |
|---|---|
| `allowedProtocols` | URL schemes that pass on URL props (lowercase, with the colon). Relative URLs always pass. |
| `blockedProps` | Extra prop names to drop. Wins over `allowedProps`. |
| `allowComponents` | Component names that may render. Others render nothing. |
| `knownPropsOnly` | Turns on the prop allow-list described above. |
| `allowedProps` | Extra prop names that pass the allow-list, with any value: `className`, or the props of your own components. |
| `allowedTags` | Lowercase element names `tag` and `as` may take. Replaces the built-in list, and re-enables both under the allow-list. |

`tag` and `as` are two names of one prop, so listing either in `blockedProps` or `allowedProps` covers both.

To widen the untrusted level on purpose, spread `strictSanitizePolicy`:

```tsx
import { Md, strictSanitizePolicy } from "@vaneui/md";

<Md
  content={userMarkdown}
  sanitize={{ ...strictSanitizePolicy, allowedProps: ["className"], allowedTags: ["section", "aside"] }}
  parseFrontmatter={parseYamlFrontmatter}
  components={registry}
/>
```

No policy switches the floor off: `allowedProps: ["onClick"]` or `allowedTags: ["script"]` changes nothing. The `sanitize` prop replaces a preset's policy instead of merging with it, so start from the policy you want to keep.

### What the policy does not cover

- It applies to the props of `vaneui` fences. Markdoc syntax in the Markdown body is not restricted by it: annotations can still set an `id` and classes on a node (`# Title {% #top .wide %}`), and the document can read every variable and call every tag and function you put in `config`. An attribute value the built-in renderers cannot write as text (a map, a list, NaN or Infinity, from an annotation or a frontmatter variable, such as `{% id={toString: 1} %}`) is dropped at any level, and the node renders as it does without it. Data shaped like a Markdoc tag (a map with `$$mdtype: Tag`, in a frontmatter, `config.variables` or a preset) renders as nothing, like any other map, wherever the document reads it. If the content needs no tags, pass `tagSyntax={false}` as well, which turns all of that off (see [Tag syntax in the content](#tag-syntax-in-the-content)).
- The boolean props stay available at the untrusted level, including layout props such as `fixed` or `absolute`. Add them to `blockedProps` if untrusted content must not take elements out of the flow.
- A component in your own registry receives the props that pass. If it turns a prop into markup, an element name or a URL by itself, check that prop in the component.

## Post-transform hook

The `transform` prop runs on Markdoc's renderable tree after transform and before render, so it can rewrite nodes. Built-in helpers: `headingAnchors(options?)` and `rewriteLinks(fn)`. An attribute a hook sets on a built-in renderer is written when it is a string or a finite number (and the boolean props of `@vaneui/ui`): a map other than `style`, a list, NaN or Infinity is dropped, so give a list attribute as one string (`srcSet: "/a.png 1x, /b.png 2x"`, `"data-x": "a b"`). A `theme` is dropped too, unless it is a `@vaneui/ui` component theme, and so are a `className` or `class` that is not a string and a `tag` or `as` that names no element. Build the tags a hook adds with `new Markdoc.Tag(name, attributes, children)`: a plain object with `$$mdtype: "Tag"` is data, and renders as nothing. So is every tag of a copy of the tree made through JSON (`JSON.parse(JSON.stringify(tree))`) or with `structuredClone`, which keep no classes: a hook that returns such a copy renders nothing. Copy a tree with a function that keeps each object's prototype, or rebuild its tags with `new Markdoc.Tag`. A hook result that is no tag, list, text or number (a map, a class instance) renders as nothing too.

```tsx
import { Md, headingAnchors } from "@vaneui/md";

<Md content={md} transform={headingAnchors()} />
```

`headingAnchors` gives every heading without an id one made from its text, inline code included:

| Heading | `id` |
|---|---|
| `## Getting started` | `getting-started` |
| ``## Using `useTheme` hook`` | `using-usetheme-hook` |
| `## Привет мир` | `привет-мир` |
| `## 你好` | `你好` |
| a second `## Setup` | `setup-1` (then `setup-2`, and so on) |

The slug is lower case, drops punctuation and turns whitespace and `_` into `-`. It keeps the letters and digits of every script. An id is used once per document: repeats are numbered, counting the ids headings already carry (`## Title {% #my-id %}`). A heading with nothing left to slug (only punctuation or emoji) gets no id. An id that is not a string or a finite number (a map or a list from an annotation or a frontmatter variable) counts as none, so the heading gets one from its text.

It accepts `{ slug, link, name, prefix }`. Pass `slug` to match your own anchor convention (for example a docs site whose table of contents computes ids a specific way; repeats of the slug it returns are still numbered), `link: true` to wrap each heading in a plain `<a href="#id">` (a heading that holds a link of its own keeps only the id, since links cannot nest), and `name` when you render headings under a non-default component name.

```tsx
<Md content={md} transform={headingAnchors({ slug: myToId, link: true })} />
```

Ids are unique within one document, not across the page. When a page shows several documents with the same headings (chat messages, comments), give each its own `prefix`, which goes before every id the transform makes: `headingAnchors({ prefix: `msg-${message.id}-` })` gives `msg-12-setup`. Without one, both documents get `id="setup"` and the second one's anchor link scrolls to the first. Ids a document sets itself stay as written.

## Streaming

`MdStream` renders growing Markdown, for example token-by-token model output. It is a client component, exported from `@vaneui/md/client`, and takes the same props as `<Md>`:

```tsx
import { MdStream } from "@vaneui/md/client";
import { prismHighlighter } from "@vaneui/md/prism";

const highlight = prismHighlighter();

<MdStream content={streamingText} highlight={highlight} />
```

The output is the same as `<Md>` for the same source at every step: the source is rendered as one document in one wrapper, so a loose list keeps its numbering, `{% if %}` hides its content, and reference links, frontmatter variables, partials and a `transform` hook work across blocks.

One thing differs while a `vaneui` fence streams. Until its closing line arrives, its YAML is cut off anywhere (an open quote, a key without its value, a chart without its data), which `<Md>` would show as an error card. `MdStream` keeps the last content of the fence that rendered without an error instead, or nothing until the first one does, so the components grow as the YAML arrives, keep their state (an opened accordion item stays open) and the answer does not jump. It also keeps it while the last line has words but no colon yet (`- Text succ`), since those may still become a key, which would otherwise show as text inside the parent component; a string in a list shows once its line ends. Once the fence closes it renders as in `<Md>`, errors included. A stream that stops inside a fence keeps that last content; render the finished text with `<Md>` to show its errors.

On every update `MdStream` parses and transforms the whole source, then React renders again only the top-level blocks (a paragraph, a list, a table, a code fence) whose transformed content changed. An unchanged block keeps its DOM nodes and component state, and its code is not highlighted again. That parse takes time in proportion to the length of the source (around 10ms per 10,000 characters measured in Node), so for long outputs update once per animation frame instead of once per token.

Blocks are compared by content, so passing a new `config` or `rendererTheme` object with the same content on every render is fine. Functions and components are compared by identity: create `highlight`, `transform`, `parseFrontmatter` and the components in `config.components` once (outside the component or in a memo), or every block renders again on every update.

`splitBlocks(source)` (main entry) and `useMdStream(content)` (client entry) return the source text of each top-level block as `<Md>` parses it: a whole list, blockquote, table or code fence, or a block tag with everything up to its closing tag, each an exact slice of the source. Use them to count or measure blocks. Rendering each block as its own `<Md>` is not the same document, because reference links, variables and conditions span blocks.

## Upgrading from 1.2

1.3.0 made the main entry safe to import from React Server Components. Everything that needs React context or hooks moved to a new client entry, `@vaneui/md/client`, and is no longer exported from `@vaneui/md`:

| Name | Import it from |
|---|---|
| `MdStream`, `useMdStream` | `@vaneui/md/client` |
| `RegistryContext`, `ParserContext`, `HighlightContext`, `SanitizeContext`, `RendererThemeContext` | `@vaneui/md/client` |

```diff
-import { Md, MdStream, RendererThemeContext } from "@vaneui/md";
+import { Md, MdStream, RendererThemeContext } from "@vaneui/md/client";
```

Three things behave differently after the move:

- `Md` and `createMd` from `@vaneui/md` no longer read a `RendererThemeContext.Provider` above them, and no longer provide the contexts to custom renderers. Import `Md` and `createMd` from `@vaneui/md/client` to keep both, or pass the theme with the `rendererTheme` prop or a preset.
- The built-in renderers get their theme, highlighter and fence parser from `<Md>` as a prop instead of from context. A built-in renderer such as `MdFence` that you render yourself, inside a custom component or through the `vaneui` fence registry, renders with `defaultRendererTheme`, no highlighter and no fence parser, with either entry.
- `@vaneui/md/client` is a client module (`"use client"`). A Server Component cannot pass it function props such as `highlight`, `transform` or `parseFrontmatter`: render it from a client component, or use `Md` from `@vaneui/md`.

`splitBlocks`, `createMd`, the `Md*` renderers, the presets and the types stay on the main entry. The changes of every release are in [CHANGELOG.md](./CHANGELOG.md).

## Exports

- `@vaneui/md` — `Md`, `createMd`, all `Md*` renderers, `mergePresets`, `untrustedPreset`, `splitBlocks`, `renderSpec`, `expandShorthand`, `collapseShorthand`, `visit`, `headingAnchors`, `rewriteLinks`, `defaultNodesConfig`, `defaultComponents`, `defaultTagsConfig`, `defaultRendererTheme`, `mergeRendererTheme`, `strictSanitizePolicy`, and the types (`MdPreset`, `MdPartial`, `MdTransform`, `MdRenderContext`, `HighlightFn`, `SanitizePolicy`, and more). Safe to import from Server Components.
- `@vaneui/md/client` — the context-aware `Md`, `createMd`, `MdStream`, `useMdStream`, and the contexts (`RegistryContext`, `ParserContext`, `HighlightContext`, `RendererThemeContext`, `SanitizeContext`). Built with a `"use client"` banner.
- `@vaneui/md/shiki` — `shikiHighlighter`, `shikiPreset`. `shiki` is an optional peer dependency.
- `@vaneui/md/prism` — `prismHighlighter`, `prismPreset`. `prism-react-renderer` is an optional peer dependency.
- `@vaneui/md/yaml` — `parseYamlFrontmatter`, a thin wrapper over `yaml.parse`. `yaml` is an optional peer dependency.
- `@vaneui/md/registry` — `defaultRegistry`, the safe component allowlist. Imported only when used, so consumers who do not render `vaneui` fences pay no bundle cost.
- `@vaneui/md/charts` — `chartsRegistry`, the charts of `@vaneui/charts` for `vaneui` fences, and `chartFenceProps`, the props a chart fence takes. `@vaneui/charts` is an optional peer dependency.
- `@vaneui/md/include` (Node only) exports `resolveIncludes`, `resolveIncludesAsync` and `IncludeError` for expanding `{% include %}` tags at load time, plus the option and error-code types.
- `@vaneui/md/styles` — the `.vaneui-md` prose-rhythm layer. It adds spacing rules built on VaneUI tokens; it does not re-bundle `@vaneui/ui` CSS. Import it alongside your VaneUI CSS.

Every JavaScript entry is built as an ES module and as CommonJS, each with its own type declarations (`.d.mts` for `import`, `.d.cts` for `require`), so the types resolve under TypeScript's `node16`, `nodenext` and `bundler` module resolution.

## Links

- [Markdown rendering guide](https://vaneui.com/docs/getting-started/markdown) on vaneui.com
- [VaneUI documentation](https://vaneui.com/docs)
- [`@vaneui/ui` on npm](https://www.npmjs.com/package/@vaneui/ui)
- [Changelog](https://github.com/vaneui/md/blob/main/CHANGELOG.md)
- Contact: [hello@vaneui.com](mailto:hello@vaneui.com)

## Development

Development and CI run on Node 24 (`.nvmrc`). The published package sets no `engines` field, because `dist` also runs on older Node releases.

```bash
npm install
npm run type-check   # tsc --noEmit
npm test             # type-check + jest
npm run build        # clean + rollup (CJS + ESM) + types for both module systems + postcss + dist checks
npm run check:package  # publint and Are the Types Wrong on the packed tarball (after a build)
npm run playground   # install + run the playground dev server
```

## License

[MIT](./LICENSE)
