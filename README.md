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

Import one `@vaneui/ui` stylesheet in your app, or the output has no styles. Import the styles of this package after it: they set the space between the paragraphs, headings, lists and other blocks.

```ts
import "@vaneui/ui/css";
import "@vaneui/md/styles";
```

Wrap the app in `@vaneui/ui`'s `ThemeProvider` when you want to change the theme. [Installation](https://vaneui.com/docs/getting-started/installation) on vaneui.com covers the prebuilt stylesheet and the Tailwind v4 setup.

## What Markdown it reads

| Markdown | What you get |
|---|---|
| Headings with `#`, paragraphs, bold, italic, `~~strikethrough~~`, inline code, line breaks | Works |
| Lists and numbered lists, one inside the other, from any start number | Works |
| Links, `<https://example.com>` in angle brackets, reference links, images, with their titles | Works |
| Tables with column alignment, quotes, `---` rules, code blocks between ```` ``` ```` or `~~~` | Works |
| HTML comments (`<!-- note -->`) | Left out of the page. Inside code they show as written |
| Raw HTML (`<br>`, `<details>`) | Shown as text, never as HTML |
| Task lists (`- [ ]`), footnotes, links without brackets (`https://example.com`), math, `:emoji:`, `> [!NOTE]` alerts | Not supported. Most of it shows as written |
| Headings underlined with `===` or `---`, code by indentation | Not supported. Use `#` headings and code blocks |

Two more things are read besides Markdown: Markdoc tags such as `{% if %}` (see [Tag syntax in the content](#tag-syntax-in-the-content)) and `vaneui` code blocks that turn into components (see [The `vaneui` fence](#the-vaneui-fence)).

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
| `rendererTheme` | `MdRendererTheme` | How each part of the Markdown looks, such as the quotes or the inline code. See [Per-renderer visual defaults](#per-renderer-visual-defaults-renderertheme). |
| `highlight` | `(code, language, meta?) => ReactNode` | Colors code blocks. See [Syntax highlighting](#syntax-highlighting). |
| `transform` | `MdTransform` | Changes the parsed document before it renders, for example to give headings an id. See [Post-transform hook](#post-transform-hook). |
| `sanitize` | `SanitizePolicy` | Limits what a `vaneui` fence may pass to a component. See [Safe rendering of untrusted content](#safe-rendering-of-untrusted-content). |
| `presets` | `MdPreset[]` | Bundles of these settings. See [Presets and createMd()](#presets-and-createmd). |
| `config` | `MdConfig` | Override Markdoc `nodes`, `components`, `tags`, `functions`, or `variables`, and register named `partials` for the `{% partial %}` tag. See [Customizing renderers](#customizing-renderers-config). |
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

`@vaneui/md/include` lets one `.md` file pull in another by its path:

```md
# Guide

{% include "parts/intro.md" %}

{% include file="/shared/footer.md" /%}
```

Expand the tags before you pass the text to `<Md>`:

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

It reads files, so it runs in Node only: on the server or in a build step, never in the browser. The result is plain Markdown, so a table of contents, a search index or `llms.txt` made from it holds the included text too.

- The tag must be alone on its line. Tags inside code blocks and comments are left as they are.
- A path starts at the folder of the file with the tag. A leading `/` starts at `root`.
- An include must stay inside `root` and be a `.md`, `.mdoc` or `.markdown` file, so a tag cannot show a secret.
- An included file can include others. It loses its frontmatter.
- An include in a list item or a quote stays in it.

| Option | Description |
|---|---|
| `filePath` | Path of the file `source` was read from. Required. |
| `root` | Includes must stay inside this directory, and a leading `/` starts here. Default: `process.cwd()`. |
| `extensions` | File extensions an include may have. `false` allows any file. Default: `[".md", ".mdoc", ".markdown"]`. |
| `onError` | `(error: IncludeError) => string`. Returns the text that takes the place of the failed tag (`""` removes the line). It must return a string, not a promise. Default: throw the error. |
| `onInclude` | `(absolutePath, fromPath) => void`. Called for each file that was included, in order, for example to collect the files a watcher should follow. |
| `readFile` | `(absolutePath) => string`. Your own reader, for files that are not on disk. Throw an error with `code: "ENOENT"` for a missing file. Default: read UTF-8 from disk. |
| `checkRealPaths` | Follow symlinks before the checks above. Default: `true`, but `false` with your own `readFile`. |
| `maxDepth`, `maxIncludes`, `maxOutputLength` | Limits on nesting (`16`), on includes per call (`1000`) and on the length of the result (`10_000_000` characters). |

A failed include throws an `IncludeError` that names the tag and its place, such as `Include "parts/x.md" not found (in guide/page.md:12)`. Its `code` says what went wrong: `"not-found"`, `"cycle"`, `"max-depth"`, `"limit"`, `"outside-root"`, `"extension"` or `"read-failed"`.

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

[Including other files: the rare cases](https://github.com/vaneui/md/blob/main/docs/includes.md) covers symlinks, tabs, files that end inside a code block and each error in full.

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

| Value | Becomes |
|---|---|
| nothing | A component with no content |
| text, a number, `true` or `false` | The content, as text |
| a list | The content, one component or text per item |
| a map | Props for lowercase keys (`href`, `src`, `children`), components inside for the keys that start with a capital |

YAML reads `9.90` as the number 9.9, so `Text: 9.90` shows 9.9. Put it in quotes to keep the zero: `Text: "9.90"`.

A `Divider`, `Img`, `Progress` or `Spinner` needs no content. A number, `true` or `false` there prints nothing, so `Divider: true` is a plain divider.

When a component needs other props, such as a link, use the map form. `text` is its content:

````md
```vaneui
Button primary filled:
  href: /get-started
  text: Get started
```
````

The two can be mixed. Here `id` is a prop, and `Title` and `Text` are what the card holds:

````md
```vaneui
Card:
  id: plan
  Title: Pro
  Text: For a team of ten.
```
````

One key can stand only once in a map, so use a list when the card holds two `Text`s. A fence can also hold several components, one after the other, as a map or as a list:

````md
```vaneui
Alert success: Your changes are saved.
Button primary:
  href: /projects
  text: Back to the projects
```
````

Component names start with a capital letter. That is how a component is told apart from a prop, so lowercase keys are props. The rows of a chart are data, whatever their keys.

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

`@vaneui/md/charts` exports `chartsRegistry`, the thirteen charts of [`@vaneui/charts`](https://github.com/vaneui/charts) (`LineChart`, `AreaChart`, `BarChart`, `ComboChart`, `ScatterChart`, `DonutChart`, `SegmentedBar`, `FunnelChart`, `Heatmap`, `Gauge`, `StatusTracker`, `Sparkline`, `BarList`) as fence components. Install `@vaneui/charts` (any version from 0.3 to 0.5), import its stylesheet next to the VaneUI one and add the charts to the registry:

```tsx
import "@vaneui/charts/css";
import { Md } from "@vaneui/md";
import { parseYamlFrontmatter } from "@vaneui/md/yaml";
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

`DonutChart`, `SegmentedBar`, `FunnelChart` and `BarList` take their parts as `data`, a list of `label` and `value` pairs:

````md
```vaneui
DonutChart:
  aria-label: Plans
  data:
    - { label: Pro, value: 54 }
    - { label: Team, value: 28 }
```
````

A chart in a fence takes the props it takes in JSX, but for functions (`format` as a function, `onValueClick`, `renderTooltip`), which YAML cannot hold. `format`, `xFormat` and `sizeFormat` are options of `Intl.NumberFormat`. The `x`, `y` and `size` of a `ScatterChart` are the names of columns, or maps that also name the axis: `x: { key: spend, label: Spend }`.

A mistake in a fence never stops the document:

- A chart without the data it needs shows an error card in its place.
- A row that is not a map is left out, and a label that is a map or a list counts as missing.
- A prop with a wrong value (a `format` that `Intl.NumberFormat` rejects, an unknown locale, a color that is not a plain CSS color, an `aria-label` that is not text) is dropped, and the chart's default applies.

`chartsRegistry` holds no hooks, so it works with the main `Md` in a Server Component. The charts themselves are client components.

With `untrustedPreset` or `strictSanitizePolicy`, a fence passes only the props `@vaneui/ui` knows, so a chart loses its data and shows the error card. Allow the props of the charts with `chartFenceProps`. It holds the data props and the on/off props (`stacked`, `noGrid`, `noLegend` and so on), and the values are still checked as above:

```tsx
import { Md, strictSanitizePolicy } from "@vaneui/md";
import { parseYamlFrontmatter } from "@vaneui/md/yaml";
import { defaultRegistry } from "@vaneui/md/registry";
import { chartFenceProps, chartsRegistry } from "@vaneui/md/charts";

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

In client components, `Md` from `@vaneui/md/client` also inherits an outer `RendererThemeContext.Provider` (from the same entry). The `rendererTheme` prop wins over the provider. The provider's value takes the place of the package's look, so spread `defaultRendererTheme` into it to keep the rest. `Md` from `@vaneui/md` ignores the provider.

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

Your text contains `{% ... %}` and shows an error? Pass `tagSyntax={false}`, and it shows as written:

```tsx
<Md content={text} tagSyntax={false} />
```

By default `<Md>` reads `{% ... %}` as Markdoc: a tag (`{% if $user %}`), a variable (`{% $user.name %}`), a function call, or an annotation that sets an id or a class (`# Title {% #top %}`). Text about template code, or from a model, often holds the same characters for other reasons, such as `{% for item in items %}`.

With `tagSyntax={false}` nothing of that is read, so the content cannot reach what you put in `config.tags`, `config.functions`, `config.variables` or `config.partials`. Markdown itself, frontmatter, code blocks and `vaneui` fences work as before. A preset can set it too: `createMd().use({ tagSyntax: false })`.

With tag syntax on, a mistake does not stop the page:

- A tag that cannot be read shows an error in its place, and the rest of the page renders. In a sentence the error is a `<span>` (`MdErrorInline`), on a line of its own a card (`MdError`).
- A tag that nests lists, maps or function calls more than 100 levels deep counts as one that cannot be read.
- A tag inside a paragraph, a list item or a quote that is never closed ends there. A tag on a line of its own that is never closed takes the rest of the document. `Markdoc.validate` reports both as `missing-closing`.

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

The hook signature is `(code, language, meta?) => ReactNode`, so any function of that shape works as a custom engine. `meta` is what stands after the language on the first line of the code block. For this one, `language` is `tsx` and `meta` is `title="app.tsx" {2}`:

````md
```tsx title="app.tsx" {2}
const app = <App />;
```
````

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

The output is the same as `<Md>` for the same source at every step, but for the two things below: the source is rendered as one document in one wrapper, so a loose list keeps its numbering, `{% if %}` hides its content, and reference links, frontmatter variables, partials and a `transform` hook work across blocks.

Two things differ while the text grows. When it is complete, render it with `<Md>`.

An unfinished comment (`<!-- note` without its `-->`) is hidden until a blank line, or until the list item or quote it is in ends. `<Md>` shows it as text.

A `vaneui` fence shows no errors while it streams. Until its closing line arrives, its YAML is cut off anywhere (an open quote, a key without its value, a chart without its data), which `<Md>` would show as an error card. `MdStream` keeps the last content of the fence that rendered without an error instead, or nothing until the first one does, so the components grow as the YAML arrives, keep their state (an opened accordion item stays open) and the answer does not jump. It also keeps it while the last line has words but no colon yet (`- Text succ`), since those may still become a key, which would otherwise show as text inside the parent component; a string in a list shows once its line ends. Once the fence closes it renders as in `<Md>`, errors included. A stream that stops inside a fence keeps that last content, and only `<Md>` shows its errors.

On every update `MdStream` parses and transforms the whole source, then React renders again only the top-level blocks (a paragraph, a list, a table, a code fence) whose transformed content changed. An unchanged block keeps its DOM nodes and component state, and its code is not highlighted again. That parse takes time in proportion to the length of the source (around 10ms per 10,000 characters measured in Node), so for long outputs update once per animation frame instead of once per token.

Blocks are compared by content, so passing a new `config` or `rendererTheme` object with the same content on every render is fine. Functions and components are compared by identity: create `highlight`, `transform`, `parseFrontmatter` and the components in `config.components` once (outside the component or in a memo), or every block renders again on every update.

`splitBlocks(source)` (main entry) and `useMdStream(content)` (client entry) return the source text of each top-level block as `<Md>` parses it: a whole list, blockquote, table or code fence, or a block tag with everything up to its closing tag, each an exact slice of the source. Use them to count or measure blocks. Both take `{ tagSyntax: false }` as a second argument, for text you render with that prop. Rendering each block as its own `<Md>` is not the same document, because reference links, variables and conditions span blocks.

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

- `@vaneui/md` — `Md`, `createMd`, all `Md*` renderers, `mergePresets`, `untrustedPreset`, `splitBlocks`, `renderSpec`, `expandShorthand`, `collapseShorthand`, `visit`, `composeTransforms`, `headingAnchors`, `rewriteLinks`, `defaultNodesConfig`, `defaultComponents`, `defaultTagsConfig`, `defaultRendererTheme`, `mergeRendererTheme`, `strictSanitizePolicy`, and the types (`MdPreset`, `MdPartial`, `MdTransform`, `MdRenderContext`, `HighlightFn`, `SanitizePolicy`, and more). Safe to import from Server Components.
- `@vaneui/md/client` — the context-aware `Md`, `createMd`, `MdStream`, `useMdStream`, and the contexts (`RegistryContext`, `ParserContext`, `HighlightContext`, `RendererThemeContext`, `SanitizeContext`). Built with a `"use client"` banner.
- `@vaneui/md/shiki` — `shikiHighlighter`, `shikiPreset`. `shiki` is an optional peer dependency.
- `@vaneui/md/prism` — `prismHighlighter`, `prismPreset`. `prism-react-renderer` is an optional peer dependency.
- `@vaneui/md/yaml` — `parseYamlFrontmatter`, a thin wrapper over `yaml.parse`. `yaml` is an optional peer dependency.
- `@vaneui/md/registry` — `defaultRegistry`, the safe component allowlist. Imported only when used, so consumers who do not render `vaneui` fences pay no bundle cost.
- `@vaneui/md/spec` — `renderSpec`, `expandShorthand`, `collapseShorthand` and `sanitizeSpecProps`, the parts behind a `vaneui` fence, for an editor or a renderer of your own. Safe to import from Server Components.
- `@vaneui/md/charts` — `chartsRegistry`, the charts of `@vaneui/charts` for `vaneui` fences, and `chartFenceProps`, the props a chart fence takes, for `allowedProps` in a policy. `@vaneui/charts` is an optional peer dependency.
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
