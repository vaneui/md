# CLAUDE.md — @vaneui/md

## What This Is

`@vaneui/md` is a React markdown renderer that parses Markdown via Markdoc and renders the output using `@vaneui/ui` components. It's a thin layer: Markdoc handles parsing/transformation, and each markdown node is mapped to a VaneUI component (e.g., `# heading` → `Title`, `> quote` → `Card`, `` `code` `` → `Code`).

Peer dependency on `@vaneui/ui` — this project does not work standalone.

For styled output, the host app must render `<Md>` inside `@vaneui/ui`'s `ThemeProvider` and import exactly one `@vaneui/ui` stylesheet (`@vaneui/ui/css`, or `@vaneui/ui/vars` if the app runs its own Tailwind v4 build).

## Stack

- TypeScript, React 19 (peer range: 18 or 19, the range `@vaneui/ui` supports)
- Markdoc (`@markdoc/markdoc` ^0.5.11) for parsing + AST transformation. Releases before 0.5.11 carry a Markdown tokenizer that loops forever on about 100 unclosed inline tags in one paragraph, so the range must not go lower. Markdoc is a runtime dependency and stays external in every bundle (`external` in `rollup.config.mjs`), so the installed copy is the one that runs. Read it only through its default export (`Markdoc.Tag`, `Markdoc.parse`, never `import { Tag }` as a value): Node cannot import names from Markdoc's CommonJS build, and the default export has the same members whether it is that build's `module.exports` or the ESM build's class.
- Rollup for JS bundling (CJS + ESM dual output)
- PostCSS for CSS bundling
- Jest + ts-jest + jsdom for testing
- Peer dependency on `@vaneui/ui`

## Commands

Development and CI use Node 24 (`.nvmrc`, the workflows). `package.json` has no `engines` field on purpose: the published code runs on older Node releases, and an `engines` pin made installs warn or fail there.

```bash
npm run type-check     # tsc --noEmit
npm run build          # clean + build:js (rollup) + build:types + build:css (postcss) + scripts/check-dist.mjs
npm run build:js       # type-check + rollup (CJS + ESM)
npm run build:types    # scripts/generate-dual-types.mjs: a .d.mts and a .d.cts next to every .d.ts in dist
npm run build:css      # PostCSS bundle to dist/styles/index.css
npm test               # type-check + check:comments + jest
npm run check:comments # fails on a comment longer than one line of 120 characters
npm run check:package  # publint + @arethetypeswrong/cli on the packed tarball (run after a build)
npm run playground     # install + run playground dev server
```

**Always run `npm run build` + `npm test` before reporting work complete.** Both must pass. After a change to `package.json` (`exports`, `files`, dependencies), the rollup config or the entry list, also run `npm run check:package`.

**Types for both module systems.** The package is `"type": "module"`, so each `exports` entry has an `import` condition (`.d.mts` + `.esm.js`) and a `require` condition (`.d.cts` + `.cjs`). `scripts/generate-dual-types.mjs` copies every `.d.ts` rollup emits to both variants and rewrites relative specifiers to `.mjs` / `.cjs`, which TypeScript resolves to the `.d.mts` / `.d.cts` next to them, so the types resolve under `node16` / `nodenext` as well as `bundler`. A new entry needs its own `exports` block with both conditions. The `./styles` entry has both conditions too: their `types` targets are an empty module (`dist/styles/index.d.mts` and `.d.cts`, written by the same script), so `import "@vaneui/md/styles"` in a TypeScript file resolves, and its top-level `default` has to stay: Tailwind resolves `@import "@vaneui/md/styles"` under the `style` condition alone and fails without it. `.attw.json` ignores the `node10` resolution mode, which cannot see `exports` subpaths.

## Project Structure

```
src/
├── components/              # All markdown renderers
│   ├── md.tsx               # prepareMd / renderTree / finishMd (renderMd runs the three) + main <Md> (no React context; passes `mdContext` to built-in renderers)
│   ├── md-client.tsx        # Client <Md>: inherits RendererThemeContext, provides all five contexts (withProviders)
│   ├── md-components.tsx    # Barrel exports all MdXxx components
│   ├── structure/           # MdDocument, MdInline
│   ├── headings/            # MdHeading
│   ├── text/                # MdParagraph, MdText, MdStrong, MdEm, MdS, MdCode
│   ├── links/               # MdLink
│   ├── media/               # MdImage
│   ├── lists/               # MdList, MdItem
│   ├── blocks/              # MdBlockquote, MdHr
│   ├── code/                # MdFence — handles both code blocks AND `vaneui` spec fences
│   ├── tables/              # MdTable, MdThead, MdTbody, MdTr, MdTd, MdTh
│   ├── breaks/              # MdHardbreak, MdSoftbreak
│   └── errors/              # MdError (block card), MdErrorInline (span for errors where a tag is inline)
├── config/
│   └── default-config.ts    # Markdoc node config + default component mapping
├── styles/
│   └── index.css            # PostCSS source, bundled to dist/styles/index.css
├── tests/                   # Jest tests (md.test, theme tests, node tests)
├── types/                   # MdProps, MdConfig, theme types
├── renderContext.ts         # MdRenderContext (the `mdContext` prop), rendererThemeOf, FrontmatterParser, HighlightFn
├── context.ts               # The five React contexts; client entry only
├── client.tsx               # Client entry (@vaneui/md/client): client Md, MdStream, useMdStream, contexts
├── stream.tsx               # MdStream (one document, memoized top-level blocks), useMdStream (client entry only)
├── splitBlocks.ts           # splitBlocks: the source text of each top-level block, from the tokens parseMarkdown uses (`markdownTokens`)
├── rendererTheme.ts         # MdRendererTheme, defaultRendererTheme, mergeRendererTheme
├── spec.ts                  # ComponentSpec, renderSpec, expandShorthand, collapseShorthand, sanitizeSpecProps (subpath: @vaneui/md/spec)
├── fenceSpec.ts             # fenceSpec: the spec a `vaneui` fence holds, a top-level list included, shared by MdFence and MdStream (internal)
├── specComponent.ts         # registeredComponent (own registry entries only), MAX_SPEC_DEPTH, ELEMENT_PROPS (`tag` and `as`, two names of one prop), propertyOf, isComponentTheme, and the marks of the library's own components (markLibraryComponents / libraryComponent): shared by renderSpec, specError, attributeValue and registry (internal)
├── specError.ts             # specError: the first error card a spec would render, which MdStream asks of a streaming fence (internal)
├── fenceCheck.ts            # FENCE_CHECK, fenceCheckOf: the props check a chart entry of @vaneui/md/charts carries (internal)
├── transform.ts             # MdTransform, visit, composeTransforms, headingAnchors (slug ids: any script, inline code text, repeats numbered -1, -2, a `prefix` per document), rewriteLinks
├── registry.ts              # defaultRegistry — safe VaneUI component allowlist, marked as the library's own components when it loads (subpath: @vaneui/md/registry)
├── charts.tsx               # chartsRegistry + chartFenceProps: @vaneui/charts in vaneui fences, props and label cells checked first (subpath: @vaneui/md/charts)
├── yaml.ts                  # parseYamlFrontmatter (subpath: @vaneui/md/yaml)
├── tags.ts                  # partialTag, includeTag (defaultTagsConfig), parseMarkdown (self-closing tags, closeOpenTags), transformError, selfClosingTagNames, preparePartials + partial parse cache
├── tokenizer.ts             # tokenize: the shared Markdoc tokenizers (one per tagSyntax and streaming, made on first use), wrapped by guardValueNesting, guardInlineNesting, guardBlockNesting and hideComments, output capped by limitEmphasisNesting; withoutByteOrderMark (internal)
├── comments.ts              # hideComments: the rules that leave HTML comments out of the document (internal)
├── eachNode.ts              # eachNode, MAX_RENDER_DEPTH: the one walk over lists in the transformed tree, which stops at the depth the page shows (internal)
├── include.ts               # resolveIncludes / resolveIncludesAsync / IncludeError (Node-only subpath: @vaneui/md/include)
├── include-blocks.ts        # BlockScanner: which lines are fenced code or a comment, read like Markdoc (internal to include.ts)
├── prism.tsx, shiki.tsx     # Highlight adapters (subpaths @vaneui/md/prism and @vaneui/md/shiki)
├── trimNewlines.ts          # trimTrailingNewlines, a linear-time trim for the highlight adapters (internal)
├── styleMap.ts              # styleMap: the `style` a renderer or a fence component keeps: a copy of a plain map without keys or values React cannot write (internal)
├── attributeValue.ts        # writableProps (a built-in renderer's props without values React cannot write, run in `reactWith`), attributeValue / attributeText (an attribute a renderer reads, as text) (internal)
├── tagShapes.ts             # withoutTagShapes: the transformed tree with variable data shaped like a Markdoc tag made inert (also among the props of a React element) and data that holds itself cut, run in `prepareMd` (internal)
├── setupTests.ts
└── index.ts                 # Public barrel export
```

## Key Architectural Patterns

### Rendering pipeline

1. `Md` receives `content: string`, optional `frontmatter`, `parseFrontmatter`, `components`, `rendererTheme`, `highlight`, `transform`, `sanitize`, `presets`, `tagSyntax`, `config`
2. The effective tags (`defaultTagsConfig` merged with `config.tags`, presets included) are computed first, then `parseMarkdown(content, { selfClosingTags, tagSyntax })` (`src/tags.ts`) → AST. `parseMarkdown` also gives a fence the `meta` attribute (the info after the language, without Markdoc's annotations; the highlighter's third argument, never in the DOM) and keeps the 0 an ordered list starts at, which Markdoc drops as falsy (`keepZeroStart`). Every parse in the package goes through `tokenize` (`src/tokenizer.ts`), which drops a leading byte order mark, and whose tokenizers are cached per `tagSyntax` and `streaming`. `hideComments` (`src/comments.ts`) adds a block and an inline rule that leave HTML comments out (Markdoc's own `allowComments` drops text next to a comment and searches the whole source from every opener): a comment ends with the paragraph, list item or quote it is in, a `<!--` without a `-->` is text, comments in code stay, and with `streaming` (set by `MdStream` alone) one the source ends in is hidden until a blank line or the end of its list item or quote. The rules know where the stream stands (`writtenSoFar`): a comment is still open only when its container (block rule) or its paragraph (inline rule, `lastInline`) reaches the last line with words, and a last line of quote markers or a `-` alone does not count, since it may become the `-->`. The nesting guards: one shared `Markdoc.Tokenizer` wrapped by `guardInlineNesting`, which makes Markdoc's inline tag rule decline one level below the tokenizer's nesting limit (100). Opening tags past the 99th unclosed one in a run of inline content stay as text (closing tags still close). `guardBlockNesting` does the same for block tags alone on their lines: one that would open the 100th level is read as a paragraph (an inline tag that ends with it), because at that level the Markdown tokenizer skipped every remaining line. `limitEmphasisNesting` leaves emphasis nested more than 100 deep as its markup text (`**`, `_`, `~~`): the tokenizer does not cap emphasis, and 2,000 levels overflowed the call stack in `Markdoc.parse` / `transform`. `guardValueNesting` (innermost, around Markdoc's inline `containers`, block `annotations` and core `annotations` rules) keeps a tag whose lists, maps and function calls nest more than 100 levels deep (`MAX_VALUE_DEPTH`, counted in the tag's text outside `"` strings by `nestsTooDeep`, up to the tag's end, which the package's own `findTagEnd` finds as Markdoc's `findTagEnd` does, going from one `"`, `\` or `%}` to the next with the engine's string search) from Markdoc's tag parser: Markdoc parses and resolves values by recursion, so 2,000 levels overflowed the stack in `transform` and 10,000 already in the parse. Such a tag becomes the `error` token unreadable tag syntax becomes (`VALUE_DEPTH_MESSAGE`, rendered by `transformError` as `Tag syntax error: Values nested more than 100 levels deep`, inline or on its own line; on its own line only where Markdoc's block rule reads the line as a tag). In a fence, a tag in the content that deep is blanked for the core rule (same length, line breaks kept) and its error child then gets the message and the tag's own text; a fence annotation that deep is cut from the info while the core rule runs and reported as a `fence-tag-error`. A tag at most 100 deep parses exactly as with `Markdoc.parse`. An opener that never ends is declined by the inline and block wrappers themselves (Markdoc's rule looks for the end from the same place and declines it too), the block wrapper after one native search when no `%}` follows it, so Markdoc does not scan it a second time; in fence content the end of every opener comes from one pass from the end of the content (`tagEnds`). The block wrapper counts the depth only on the call that makes a token (a silent call gets Markdoc's answer, which is the guard's), and asks Markdoc's rule at most once for a line it declines: a tag that runs past its line is put to Markdoc's rule silently first, and a no ends the call, since the call that makes a token declines in the same places. Asking it again repeated Markdoc's whole search for the tag's end, so lines that each open a variable (`{% $a`) with a `%}` far down cost twice as long. Openers that never close or close far down cost no more than Markdoc's own scan of them, which grows with the square of the source (the timing tests in `tag-nesting.test.tsx` hold `parseMarkdown` and `splitBlocks` to 1.5 times `Markdoc.parse`; they run at about 1.1 times or less). Keep the scans free of global lookups in their loops (`Math.max` per character was slow under Jest's `vm` context). Without it, a Markdoc release before 0.5.11 never returns from such a paragraph; never call `new Markdoc.Tokenizer()` or `Markdoc.parse(string)` directly in `src`. `parseMarkdown` is `Markdoc.parse` except that `include` and `partial`, while they are the library's own schemas (`selfClosingTagNames`), always parse as self-closing: every opening tag takes no children and their closing tags are dropped, so an unexpanded GitBook-style `{% include %}` cannot swallow the content after it. It also closes tags left open (`closeOpenTags`): Markdoc pairs closing tokens by position, so an unclosed tag inside inline content, fence content, a list item or a blockquote used to leave the paragraph or container on the parser's stack, which nested an empty copy of it and every later block inside it. A synthetic `tag_close` is added where that content ends, and the open tag gets the `missing-closing` error Markdoc would report; a block tag left open at the top level is left alone. A document whose tags are all closed, and that uses neither `include` nor `partial`, parses exactly as with `Markdoc.parse`. With `tagSyntax: false` (prop, preset field, `parseMarkdown` option) the parse uses a second tokenizer whose Markdoc rules (`annotations`, `containers`) are disabled through the Markdown parser's `disable`, so `{% ... %}` stays text; if a Markdoc release does not allow that, `tokenize` warns once and keeps tags on. The raw frontmatter string lives at `ast.attributes.frontmatter`.
3. Resolve effective frontmatter: `frontmatter` prop wins; else if `parseFrontmatter` is supplied, parse `ast.attributes.frontmatter`. On parse error, capture the message and surface via `<MdError>`.
4. `mergeConfig` merges user config over defaults (nodes, components, variables, tags, functions, partials). Default tags come from `defaultTagsConfig`. `config.partials` goes through `preparePartials`, which parses Markdown-string partials on first use through a module-level LRU cache (at most 100 entries and 2,000,000 characters of name plus source; a name plus source over 250,000 characters is never cached; keyed by the JSON of `[name, source, self-closing tag names]` so no two inputs collide; shared by `partialTag` outside `<Md>`), so re-renders and `MdStream` updates do not re-parse them. Markdoc's `resolve` / `transform` never mutate an AST, so cached ASTs are safe to share. The resolved frontmatter is exposed in markdown as `$markdoc.frontmatter`; the raw string at `$markdoc.frontmatterRaw`.
5. `Markdoc.transform(ast, config)` → transformed tree, then `withoutTagShapes` (`src/tagShapes.ts`). Markdoc's React renderer takes any object whose `$$mdtype` is `"Tag"` for a tag, and variable data (`$markdoc.frontmatter` from YAML or the `frontmatter` prop, `config.variables`, a preset's `variables`, a partial's `variables`, a function's result) reaches the tree unchanged, so a frontmatter value `{$$mdtype: Tag, name: script, ...}` wrote `<script>` into the server HTML under `untrustedPreset` too. A real tag is an instance of a class (the prototype's own `constructor` is a function whose `prototype` is that prototype): Markdoc's `Tag` from any copy of Markdoc (never `instanceof`, which refuses a second copy), or a class derived from it. Any other object Markdoc would take for a tag becomes an empty map, at any depth (children, attribute values, inside lists and maps), and data that holds itself is cut where it comes back (as `undefined`), so neither the renderer nor a hook loops. The props of a React element (`$$typeof` `react.transitional.element` or `react.element`) are walked too, since the renderer walks them: a tag shape there becomes `null`, and an element that changes is made again with `React.cloneElement` (type, key and ref kept; a list of several children passed one by one, so React records them as written). React's other objects (`$$typeof` symbols: a portal, a `forwardRef` or `memo` component) are left as they are. A quick read-only recursive check (`holdsTagShape`, depth 500, a budget of 1,000,000 objects) returns a tree with nothing to replace as it is; otherwise `replaceTagShapes` walks it on a stack of its own, once per object, and copies what it changes (prototype kept). Nothing given is changed.
6. The optional `transform` hook runs on that tree and its result goes through `withoutTagShapes` again (for data the hook puts in), then `renderTree` → React element tree. `renderTree` renders with `renderWith(finalTree, reactWith(mdContext), components)` (`src/components/md.tsx`), Markdoc's React renderer (`Markdoc.renderers.react`) written out with two differences: a React element in an attribute value is created again (`rebuild`: type, key, ref, its props walked, children passed one by one, with React's own `createElement`, so a built-in renderer element there gets no `mdContext`, as in 1.7.0) where Markdoc copied it key by key (the copy of an element built while `<Md>` renders took React's dev-only `_owner`, which leads back into the render tree, and overflowed the stack; the copy of one with several children made React warn for keys), and the walk stops at `MAX_RENDER_DEPTH` (100, `src/eachNode.ts`): lists nested deeper among a tag's children render as nothing, and an attribute value deeper is passed on as it is (app data a few thousand levels deep overflowed React's render or the renderer's copy). Every other walk over the tree (`lineItems`, `visit` and with it `headingAnchors` and `rewriteLinks`, `fencePath` in `stream.tsx`) opens lists through `eachNode`, which stops at the same depth: never recurse into a list in the tree without it. The root goes through `renderable` like any child, so a hook result that is no tag, list, text or number (the `{}` a JSON copy's root becomes, a map, a class instance) renders as nothing; `MdStream`'s `Block` renders through `renderTree` too. `mdContext` (`MdRenderContext`, `src/renderContext.ts`) holds what `<Md>` resolved once per instance:
   - `theme` — `mergeRendererTheme(baseTheme, rendererTheme)`; `baseTheme` is `defaultRendererTheme` for the main `Md` and the inherited `RendererThemeContext` value for the client `Md`
   - `registry` — the spec component registry (`components ?? {}`, used by `MdFence` for `vaneui` fences)
   - `parseFrontmatter` — the YAML parser (used by `MdFence` for `vaneui` fences)
   - `highlight` — the `highlight` hook, called with the code, the language and the `meta` (used by `MdFence` for code blocks; the code block card takes its optional `background`, which `prismHighlighter` and `shikiHighlighter` set from their theme, so the code fills one surface)
   - `sanitize` — the `sanitize` policy (used by `MdFence` for `vaneui` fences)

   An image with something next to it on its line (words, another image, `lineItems` in `md.tsx`) gets `inlineBlock` under its `mdImage` slot (`onTheLine`), because `@vaneui/ui` makes an `Img` a block; one alone in its paragraph stays a block. Only the built-in `MdImage` gets it, through its `mdContext`, so nothing reaches the DOM and the image stays mounted when text joins it in a stream.

   `reactWith` is the React object Markdoc renders with: its `createElement` adds `mdContext` to elements whose type is one of `defaultComponents`, and leaves every other component's props alone. Before that it passes a built-in renderer's props through `writableProps` (`src/attributeValue.ts`): Markdoc passes an attribute as it is written, whatever the schema's `type` says (`# Heading {% id={toString: 1} %}`, a frontmatter variable holding a map, a list, NaN or Infinity), and a `transform` hook can set any value, so a map, a list, a symbol, NaN or Infinity under any name, and a boolean on `id`, `colspan` or `rowspan`, is dropped (React threw on a map whose `toString` is not a function, so the document rendered nothing, and wrote the others as junk or logged an error). `children`, `ref`, `style` (the renderers read it through `styleMap`), the other booleans (VaneUI props) and functions pass. `theme` passes only as a component theme (`isComponentTheme` in `src/specComponent.ts`: an object with a `getComponentConfig` method), since each renderer's element is a `@vaneui/ui` component that renders through the theme it is given, and a hook's `theme: "dark"` threw `theme.getComponentConfig is not a function`. `className` and `class` pass only as strings, and `tag` and `as`, its new name in `@vaneui/ui` (`ELEMENT_PROPS` in `src/specComponent.ts`), only as a non-empty string, a function or a React object (`$$typeof`): the element splits its `className` and renders its `tag` (its `as` first, where it knows that name), so a hook's number or boolean threw, and a `null`, `undefined` or `""` `tag` replaced the element a renderer sets before its spread (`MdParagraph`'s `p`). It also drops children React cannot render (`renderable`): any object that is no list and none of React's own objects (`$$typeof` symbol), that is plain data (the value of `{% $markdoc %}` or `{% $__proto__ %}`) and class instances a variable holds (a `Date`, `Set`, `Map`, `RegExp`, `URL`, a promise, an app's class), which React threw on, iterated (a set's members, a map's entries) or suspended on; among the children of an HTML element, a fragment or a built-in renderer also functions and symbols, while an app's own component still gets them (render props). `writableProps` drops class instances as attribute values too (React wrote them as text: a date in the time zone of the rendering machine). The default `text` node (`transformText` in `src/config/default-config.ts`, Markdoc's own `text` schema otherwise) leaves out a value that is a thenable, or one in a list: Markdoc's transform waits for one, so the whole document became a promise. Renderer component types stay the same across renders, so nothing remounts on a client re-render.
7. The client `Md` (`src/components/md-client.tsx`, `@vaneui/md/client`) wraps the body in `RegistryContext`, `ParserContext`, `HighlightContext`, `SanitizeContext` and `RendererThemeContext` providers holding the same values, for custom renderers that read them. The main `Md` adds no providers.

`MdStream` (`src/stream.tsx`) runs the same steps on the whole source on every update, so its output equals `<Md>`'s: `prepareMd` (steps 1 to 5 and the `transform` hook), then each child of the transformed document goes through `renderTree` inside its own memoized `Block`, and the wrapper element is created by the renderer (`renderWith`, as in `<Md>`) around those blocks (it passes children that are not tags through). A block renders again only when its part of the transformed tree changed (`sameValue`: arrays, plain objects and Markdoc tags by content, everything else by identity), or when `mdContext` or the merged `components` changed in content (`useSame` keeps the earlier object otherwise, which also keeps the provider values stable). Nothing is parsed per block: reference links, conditions, variables, the partial budget and `transform` hooks span blocks. `splitBlocks` is not used by `MdStream`; it and `useMdStream` return block source text for consumers. Two differences from `<Md>`: a comment that is still open where the source ends is hidden (`streaming`, above), and while the source ends inside a `vaneui` fence (the last fence of the AST runs to the end of the source without a closing line, `openFence`), `holdOpenFence` keeps the last tag of that fence whose YAML parsed to a map with no component reporting an error (`specError` in `src/specError.ts`, internal, which calls the `FENCE_CHECK` a chart entry of `@vaneui/md/charts` carries, `src/fenceCheck.ts`), or drops the fence until one does, so no error card flashes and the drawn components are not unmounted. It also keeps that tag while the source's last line, after the fence's opening line and without quote markers, indentation and YAML `- ` markers, has words and no colon (`writingKey`): a key is written on one line, and until its colon arrives YAML reads it as a string, which a component draws as text inside its parent (`- Text succ` in a Card, `hr` under `Button:`). Once a line break follows the words they are content (a string in a list, a value on a line of its own) and render. `writingKey` reads the last line alone, scanning back from the end, so it stays linear on untrusted text. A closed fence renders as in `<Md>`.

**The main entry must stay usable from React Server Components:** nothing reachable from `src/index.ts` may call `createContext`, `useContext` or other hooks (`server-entry.test.ts` walks the import graph to enforce it). Context, hooks and `MdStream` belong in the client entry (`src/client.tsx`), which rollup builds together with the main entry so both share one chunk, and which gets the `"use client"` banner. `scripts/check-dist.mjs` (last step of `npm run build`) fails the build if a `dist/client.*` bundle lacks the banner, if any other bundle has it or uses `createContext` / `useContext`, if no bundle loads `@markdoc/markdoc` (it was bundled) or one imports names from it, or if an entry does not load in plain Node with `require` (`.cjs`) or `import` (`.esm.js`).

The styles of presets go into one `<style>` through `dangerouslySetInnerHTML`, since React 18 escapes text in it, with every `</style` written `<\/style` (`STYLE_END`). The card of a frontmatter that cannot be read stands before `.vaneui-md` and carries the class `vaneui-md-frontmatter-error`, which the stylesheet spaces from the document. The default `item` node (`transformItem`) puts the text of a list item in paragraphs when a block other than a list sits next to it, and `MdItem` carries the class `vaneui-md-item`, so the stylesheet gives the blocks of an item `--md-item-space` and leaves the `<li>`s of a chart or a fence component alone.

Every markdown node is rendered via a VaneUI-wrapped component (e.g., `MdHeading` wraps `Title`). Each renderer reads its own slot from `rendererThemeOf(props.mdContext)` (the package defaults when it is used outside `<Md>`), strips `mdContext` and `style` from the props it forwards, spreads the slot's boolean props onto the underlying VaneUI element before any markdown-supplied attributes, and passes `style={styleMap(style)}` after its spreads (a slot's `style` is not applied). The attributes a renderer reads itself are checked there, so they hold outside `<Md>` too: `href`, `title`, `src` and `alt` are written only as text (`attributeText`), `colspan`, `rowspan` and a header `width` only as a string or a finite number (`attributeValue`), inline code and a code block show a `content` only when it is text (a code block falls back to its own body, which the tag holds as its children), and a code block's `language` that is not text means no language.

### Configuration merging

Users can override any part of the default config via the `config` prop. The merge is shallow-per-key:

```tsx
<Md
  content={markdown}
  config={{
    components: { MdHeading: CustomHeading },  // replaces MdHeading
    nodes: { fence: customFenceNode },       // replaces fence handler
  }}
/>
```

Defaults live in `src/config/default-config.ts` (`defaultNodesConfig`, `defaultComponents`, `defaultTagsConfig`).

### Component naming

- Files: `Md{NodeName}.tsx` (PascalCase)
- Exported as named exports from each subfolder, re-exported from `md-components.tsx`
- Barrel `index.ts` exports everything public

### Frontmatter parsing

`<Md>` does not parse YAML by default — it accepts already-parsed data via the `frontmatter` prop, or a parser function via `parseFrontmatter`. Both forms expose data at `$markdoc.frontmatter` for in-body interpolation. The raw YAML string (whatever was between the leading `---` markers) is always exposed at `$markdoc.frontmatterRaw`.

```tsx
import { Md } from "@vaneui/md";
import { parseYamlFrontmatter } from "@vaneui/md/yaml";

// Auto-parse YAML
<Md content={md} parseFrontmatter={parseYamlFrontmatter} />

// Bring your own parser
<Md content={md} parseFrontmatter={(raw) => myParser(raw)} />

// Pre-parsed (skips parseFrontmatter even if provided)
<Md content={md} frontmatter={{ title: "Hello" }} />
```

Resolution: `frontmatter` prop > `parseFrontmatter(rawFrontmatter)` > `undefined`. Malformed YAML routes to `<MdError>` above the body — never throws. `yaml` is an optional peer dependency; consumers who never use auto-parse don't need it installed.

### Partials and includes

Two ways to reuse Markdown, at two different times:

- **Load time, by file path: `@vaneui/md/include`** (`src/include.ts`, Node only, never exported from the main entry; path resolution and containment live in `src/include-paths.ts`, which takes the `path` module as a parameter so tests can run it with `path.win32`). `resolveIncludes(source, { filePath, root })` expands block-level `{% include "x.md" %}` / `{% include file="x.md" /%}` tags in the raw text before `<Md>` sees it. A tag must be alone on its line after optional indentation or blockquote markers (that prefix is added to every included line); a tag after a list marker is left alone. Under a prefix, tabs in a line's container markers and indentation become spaces while tabs in fenced code stay (except the indentation of a 4+-indented line that looks like a closing fence), and a line starting with whitespace after a prefix ending in `>` gets an extra space. Paths resolve relative to the including file (a leading `/` or `\` resolves from `root`), must stay inside `root` and, by default, end in `.md`, `.mdoc` or `.markdown`. With `checkRealPaths` (default with the default reader) containment, the extension and cycles are checked on real paths (`fs.realpathSync.native` / `fs.promises.realpath`) and files are read from the checked real path; errors and callbacks still use the paths as resolved from the tags. Fence and comment tracking lives in `src/include-blocks.ts`: `BlockScanner` takes the lines of the whole file (a `<!--` is a comment only when a `-->` follows it) and follows markdown-it's container rules as Markdoc configures them (blockquotes and list items, lazy lines, 4+-column indentation, list interruption rules), and each `scan()` reads the next line and returns where its own text starts, so `include.ts` knows which tabs it may expand. From an opener it looks for the `-->` in the same containers, and it remembers per set of containers where that failed (`outside`), so openers that change between containers stay linear. A tag in a fence (`inFence`) or a comment (`inComment`) is left as written. Its known differences from Markdoc (tables, link reference definitions, multi-line tags, tabs after a second `>`, tags indented 4+ columns in a comment within a paragraph, frontmatter inside a leading blockquote) are listed in `docs/includes.md`, which holds the rare cases the README leaves out; the fuzz tests in `include.test.ts` compare it with `Markdoc.Tokenizer` (and, for documents with comments, with the package's own `tokenize`) and leave those out. An included file that ends inside a fence gets a closing fence, in the containers of the fence (`closePrefix`). The entry's BOM is stripped and its frontmatter copied unchanged; included files lose their frontmatter. `maxIncludes` (default 1000) caps successful includes per call, and each call caches reads and real paths. `maxOutputLength` (default 10,000,000 characters) caps the result: lines are written top-down through `Sink`s and each line's length is checked before it is built, so prefix amplification stops early; that `limit` error never goes to `onError`. Failures raise `IncludeError` (`not-found`, `cycle`, `max-depth`, `limit`, `outside-root`, `extension`, `read-failed`) unless `onError` returns replacement text (a non-string return throws a `TypeError`). `IncludeError` carries a `Symbol.for("@vaneui/md/IncludeError")` brand that its `Symbol.hasInstance` accepts on an `Error` as an own data property (read with `Object.getOwnPropertyDescriptor`, inside a try/catch for revoked proxies), so CJS and ESM copies recognize each other. The patterns run on untrusted lines, so keep them linear (no whitespace run split between two quantifiers, no trailing `.*$`). `resolveIncludesAsync` shares the same generator core. Because the expansion is textual, a consumer's TOC, search index and fence extraction all see the included content.
- **Render time, by name: `config.partials`** feeds the `{% partial file="name" variables={...} /%}` tag. `partialTag` replaces Markdoc's built-in tag: same scoping and `$$partial:filename`, but a missing partial, a cycle, nesting over 16 or a tag over the render budget renders an error in place instead of throwing. Its private state lives under `$$vaneui:*` variables (unreachable from Markdown; the tag drops them and `$$partial:filename` from the `variables` attribute, so Markdown cannot reset them). The chain lives under `$$vaneui:partialChain` (read with an `Array.isArray` guard) as `{ file, variables }` entries, where `variables` is everything the partials on the chain set. A cycle is the same file with structurally equal variables already on the chain: only same-file entries are compared, lazily, by an iterative walk that short-circuits on `===`, compares arrays and plain objects by content and anything else by identity, and treats a pair already under comparison as equal, so cyclic data (parent links) neither loops nor reports a false cycle, and recursion with changing variables (a nav tree guarded by `{% if %}`) works. The budget (`MAX_PARTIALS`, 1000 partial tags per transform, errors included, mirroring `maxIncludes`) stops exponential fan-out within the depth cap: a `PartialBudget` passes down under `$$vaneui:partialBudget`, and top-level tags share one kept in a `WeakMap` keyed by the transform's `config.tags` (a new object per `Markdoc.transform` call, kept by configs derived with a spread), so it never carries over to another transform. Past it, one error renders and later partial tags render nothing. Used inline (`node.inline`: next to text in a paragraph, heading, table cell or list item, or in link text), the partial's top-level paragraphs unwrap into their inline content (joined by a softbreak); any other block renders an inline error. The default `link` node's `transform` (`transformLink` in `src/tags.ts`) sets `$$vaneui:inLink` for the link text, and an unwrapped partial there that contains a link renders an inline error instead of nesting `<a>`; a `nodes.link` override without that transform loses the check. `file` uses a `PartialFile`-style attribute type, so `Markdoc.validate` reports unknown partials. Presets can contribute `partials` (conflict warning, `__proto__` kept as a plain key); an explicit `config.partials` entry wins per key.
- `includeTag` is the fallback for include syntax that reaches `<Md>` unexpanded: it renders an error pointing at `resolveIncludes`. `<Md>` itself never reads files. Both `includeTag` and `partialTag` are `selfClosing`, and `<Md>` parses them that way (see the pipeline above) unless `config.tags` or a preset replaces them.
- The tags emit `MdError` (block card, `mdError` slot) for block-level errors and `MdErrorInline` (a `Text tag="span"`, `mdErrorInline` slot) for errors where the tag is inline (a paragraph, heading, table cell, list item text or link text), so the DOM stays valid. A custom `components.MdError` is never placed in phrasing content. The default `error` node (tag syntax the parser cannot read) goes through `transformError`, which follows the same rule (`node.inline`) and renders the parser's message as `Tag syntax error: ...`.

### Component spec rendering — `vaneui` fences

A fenced code block tagged ``` ```vaneui ``` is parsed as YAML and materialized as a real VaneUI component tree at body position. Two settings must be in place (both supplied by `<Md>` via props and passed to `MdFence` in `mdContext`):

- **`parseFrontmatter`** — the YAML parser (same one used for top-level frontmatter)
- **`components`** — a string→component registry. Use `defaultRegistry` from `@vaneui/md/registry` for the safe VaneUI allowlist, or supply your own.

```tsx
import { defaultRegistry } from "@vaneui/md/registry";
import { parseYamlFrontmatter } from "@vaneui/md/yaml";

<Md
  content={md}
  parseFrontmatter={parseYamlFrontmatter}
  components={defaultRegistry}
/>
```

#### Complete document example

A real `.md` source combining frontmatter, body prose, variable interpolation, and an inline `vaneui` fence:

````md
---
title: Get started
author: Jane
---

# {% $markdoc.frontmatter.title %}

By {% $markdoc.frontmatter.author %}.

```vaneui
Card primary filled:
  - Title xl: Welcome
  - Text: Everything you need to ship.
```

Some intro prose. The card above renders exactly where the fence was placed.

```vaneui
Button primary filled:
  href: /get-started
  text: Get started
```

More body content...
````

Rendered with:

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

Failure modes:

| Condition | Behavior |
|---|---|
| `parseFrontmatter` not provided | Entire fence renders as a normal code block (visible YAML) |
| Malformed YAML in fence | `<MdError>` rendered above the original code block; sibling content unaffected |
| Component name not in registry (incl. empty `{}` registry, and names every object inherits such as `constructor` or `__proto__`: only the registry's own entries count) | That node renders as nothing (silent no-op); body content after the fence still renders |
| The fence is a list, or a map with several component keys | Every component renders, in the order written |
| The fence is a string or a number, or a map with no component in it | The spec is silently skipped (no component to render) |

#### Shorthand syntax (primary form)

The component name and boolean flags go in the YAML key. The value is interpreted by shape:

| Value shape | Becomes |
|---|---|
| empty | leaf with no content |
| string, finite number, `true`, `false` | `children`, as text (`contentText`; YAML reads `9.90` as 9.9, so it needs quotes) |
| list | `children` (recursively expanded) |
| map | additional props (`href`, `src`, explicit `children`, …) for lowercase keys; a key that names a component (`isComponentKey`) becomes a child, in the order written |

````md
```vaneui
Card primary filled:
  - Title xl: Welcome
  - Text: Everything you need to ship.
```
````

For components with non-boolean props, use the map form:

````md
```vaneui
Button primary filled:
  href: /get-started
  text: Get started
```
````

For components needing both children AND non-boolean props:

````md
```vaneui
Card primary:
  href: /clickable
  children:
    - Title xl: Welcome
    - Text: Done.
```
````

**Component names must start with an uppercase letter** — that's the disambiguator between shorthand specs and plain prop maps. Only the map under a component key, the fence's own map and the items of a list of children are read that way: a map in a prop (`config: {Card: 1}`) and the rows of a chart stay data, capital keys included. Lowercase keys (`title`, `author`, etc.) are left as plain data, so frontmatter metadata isn't accidentally interpreted as a component.

#### Verbose form (still supported, both compose freely)

````md
```vaneui
component: Card
primary: true
filled: true
children:
  - component: Title
    xl: true
    text: Welcome
```
````

Both forms work in the same tree. The `expandShorthand` pass runs once at the top of `renderSpec`; verbose subtrees are detected by the presence of a `component` key and passed through unchanged.

#### Internals

- `src/fenceSpec.ts` (internal) — `fenceSpec(content, parser)`: `parseYamlFrontmatter` gives `{}` for a list, since a frontmatter is a map, so a fence whose first line opens a list is parsed again as the value of a key. `MdFence` and `MdStream` both read a fence through it.
- `src/spec.ts` — `expandShorthand(node)` walks the parsed YAML and converts shorthand maps to verbose `ComponentSpec` shape; a map or a list with several components gives a list of specs. `renderSpec(spec, registry)` materializes the spec into React elements, a list of them for several roots. It reads numbers and booleans among the content as YAML gave them (`expandSpec`), so a component without content (`withoutContent`: `Divider`, `Img`, `Progress`, `Spinner`) leaves them out while text still shows; `expandShorthand` turns them into text. Depth capped at 16 levels. `collapseShorthand(spec)` is the inverse of `expandShorthand` — it turns a verbose spec back into the compact shorthand YAML shape so an editor can serialize an edited tree to a `vaneui` fence (`expandShorthand(collapseShorthand(spec))` reproduces the spec, with text, numbers, booleans and maps that are no component among the children kept).
- **Stable node identity:** a `ComponentSpec` may carry an `id` (a string or a finite number). When present it's used as the React `key` (so an editor can reorder / add / remove nodes without remounting subtrees) and is also passed through to the component as an `id` prop (dropped in allow-list mode, see below). Only a string or a finite number counts (`attributeValue`, in `renderSpec` and `specError`): any other value is neither the key nor passed on, at every level. Without an `id`, keys fall back to the positional index.
- **Fence props are sanitized at two levels** by `sanitizeSpecProps` (`src/spec.ts`; the policy type and `strictSanitizePolicy` are in `src/sanitize.ts`). The floor is always on and no policy can switch it off: `tag` and `as` are honoured only for the inert elements in `SAFE_TAGS` (a policy's `allowedTags` replaces that list, but `NEVER_TAGS` such as `script`, `style`, `iframe`, `svg` are refused even when listed). They are two names of one prop (`ELEMENT_PROPS` in `src/specComponent.ts`): `as` is the new name in `@vaneui/ui`, and a component that knows it renders it before `tag`, so each is checked on its own and kept under the name it was given, and either name in a policy's `allowedProps` or `blockedProps` covers both (`isListed`); a new name for the element goes in that set. On the floor too, `dangerouslySetInnerHTML`, `ref`, `srcDoc`, `httpEquiv` and every `on*` prop are dropped in any spelling (names are compared lower-cased with separators removed); URL props (`URL_PROPS`, matched by normalized name; `srcSet` and `ping` entry by entry) must not carry a script-executing protocol, tested after removing the control characters and whitespace a browser ignores; `rel` (any spelling, a list read as its text) loses the `opener` keyword, so a `target="_blank"` link never hands the opened page `window.opener`; `style` passes only as a plain object and `className` only as a string (a list is joined), since React throws on any other `style` and the components split `className`; a value that cannot be turned into text (`throwsAsText`: a symbol, a map whose `toString` and `valueOf` are not functions such as `{toString: 1}`, a map without a prototype, a list holding one, a list nested over 100 deep) is dropped, since React throws on it and the whole document rendered nothing. That check reads plain maps and lists from their property descriptors and never calls a function or getter the value holds (one it would have to call counts as text). A class instance, or a list holding one (`holdsInstance`: a date, a set, a map, binary data, as YAML's explicit tags `!!timestamp`, `!!set`, `!!omap`, `!!binary` give them), is dropped too, since React writes it as junk text (a date in the time zone of the rendering machine); `expandShorthand` leaves such a value as it is (walked as a map, a date became `{}` and binary data props named `0`, `1`, ...), so a date in a chart's `data` reaches the chart, which keeps valid dates (`copyData`). Every other prop passes, plain maps and lists included, so trusted documents and an app's own registry components (`config: {a: 1}`, chart `data`) work unchanged. On the `@vaneui/ui` components of `defaultRegistry` (the library components), `renderSpec` also drops, after `sanitizeSpecProps`, a `theme` that is not a component theme (`isComponentTheme`: no YAML value is one; the component renders through the theme it is given and threw on any other value) and a prop the component renders as content holding a value that is no React node (`ListItem` `icon`, `Blockquote` `cite`: a map, or a list holding one; text and numbers stay), since React threw on both and the whole document rendered nothing. The library components are known by identity, not by registry name: `@vaneui/md/registry` records them with `markLibraryComponents` when it loads, in a `WeakMap` under the global `Symbol.for("@vaneui/md/libraryComponents")` (the registry is bundled apart from the entries that render fences, like `FENCE_CHECK`), and `renderSpec` asks `libraryComponent(Component)`. So the rules hold for those components under any name and in any registry built from `defaultRegistry`, and an app's own component keeps `theme`, `icon` and `cite` as they come, also under a library component's name. A registry built straight from `@vaneui/ui` in an app that never loads `@vaneui/md/registry` is not covered. Allow-list mode (`SanitizePolicy.knownPropsOnly`, on in `strictSanitizePolicy` and so in `untrustedPreset`) passes only the `@vaneui/ui` boolean props (`ComponentKeys`), `children`, `text`, `aria-*` and `KNOWN_ATTRIBUTES`, with primitive values; `tag`, `as`, `style`, `className`, `id` and unknown props are dropped unless the policy's `allowedProps` / `allowedTags` re-open them. Look names up in a `Set` or with an own-property check, never by indexing a plain object: fence keys include `constructor`, `__proto__` and the other `Object.prototype` names. When a new prop can inject markup or behaviour, add it to the floor and to `src/tests/fencePayloads.ts`.
- `src/specError.ts` (internal, not exported from any entry) — `specError(spec, registry, sanitize)` walks a spec the way `renderSpec` does, every root of it, and returns the message of the first error card a component's fence check (`FENCE_CHECK`, `src/fenceCheck.ts`) reports, for `MdStream`. `src/specComponent.ts` holds what both walks share: `registeredComponent` and the depth cap (`MAX_SPEC_DEPTH`), and with them `ELEMENT_PROPS` (also read by `writableProps`), `propertyOf` (a property read from its descriptor, never running a getter), `isComponentTheme` (also read by `writableProps`) and the library component marks (`markLibraryComponents`, `libraryComponent`).
- `src/components/code/MdFence.tsx` — branches on `language === "vaneui"`. Reads parser, registry, highlight and sanitize from its `mdContext` prop. Catches parse errors and routes to `<MdError>` + code-block fallback.
- `src/registry.ts` — exports `defaultRegistry`, a 36-entry map of safe presentational VaneUI components. Excludes anything requiring callbacks (Modal, Popup, Menu, Input, Checkbox, Overlay, IconButton-as-button). When it loads it marks those components as library components (`markLibraryComponents`, with `icon` as `ListItem`'s content prop, `cite` as `Blockquote`'s, and `Divider`, `Img`, `Progress` and `Spinner` as `withoutContent`), which the floor's `theme` and content prop rules above and `renderNode` read. A new component whose look is complete without content is marked there.

### Per-renderer visual defaults — `rendererTheme`

Each Md renderer (`MdBlockquote`, `MdCode`, `MdEm`, etc.) has its own slot in `MdRendererTheme`. Slots hold boolean props that the renderer spreads onto its underlying VaneUI element. This solves the "shared VaneUI primitive" problem: `MdBlockquote` and `MdFence` both render `<Card>`, but each has its own theme slot, so styling them independently is straightforward.

```ts
// src/rendererTheme.ts — slot keys mirror renderer file names (md + capitalized name)
interface MdRendererTheme {
  mdBlockquote?: MdRendererProps;   // → MdBlockquote spreads on <Card>
  mdFence?: MdRendererProps;        // → MdFence spreads on <Card> (separate from blockquote)
  mdCode?: MdRendererProps;         // → MdCode
  mdEm?: MdRendererProps;           // → MdEm
  mdStrong?: MdRendererProps;       // → MdStrong
  mdS?: MdRendererProps;            // → MdS
  mdParagraph?: MdRendererProps;
  mdHeading?: MdRendererProps;
  mdLink?: MdRendererProps;
  mdList?: MdRendererProps;
  mdItem?: MdRendererProps;
  mdHr?: MdRendererProps;
  mdDocument?: MdRendererProps;
  mdImage?: MdRendererProps;
  mdError?: MdRendererProps;       // → MdError spreads on <Card>
  mdErrorInline?: MdRendererProps; // → MdErrorInline spreads on <Text tag="span"> (errors where a tag is inline)
  mdTable?: MdRendererProps;        // → MdTable spreads on <Table> (inside a scroll wrapper)
  // table cells: mdThead/mdTbody/mdTr/mdTh/mdTd spread on their matching VaneUI Table part
  // ...plus mdText, mdInline, mdHardbreak, mdSoftbreak, which nothing reads by default
}
```

The types offer `tag` only where the renderer does not set the element itself (`FixedSlotPropsOf` leaves it out for the others).

`defaultRendererTheme` carries the package's visual signatures:

```ts
{
  mdDocument:   { noGap: true },   // the stylesheet spaces the blocks
  mdBlockquote: { secondary: true, borderStart: true },
  mdCode:       { secondary: true, whitespaceNormal: true, breakWords: false },
  mdEm:         { italic: true },
  mdStrong:     { fontBold: true },
  mdS:          { lineThrough: true },
  mdError:      { danger: true },
  mdErrorInline: { danger: true },
  // other slots are empty — renderers fall through to VaneUI's own defaults
}
```

#### How a renderer consumes its slot

```tsx
// MdBlockquote.tsx
export const MdBlockquote: React.FC<MdRendererBaseProps> = (props) => {
  const { children, mdContext, style, ...rest } = props as { children: React.ReactNode; mdContext?: MdRenderContext } & Record<string, unknown>;
  const theme = rendererThemeOf(mdContext);
  return (
    <Card {...theme.mdBlockquote} {...rest} style={styleMap(style)}>
      {children}
    </Card>
  );
};
```

The slot spreads first, then `...rest` from Markdoc, then `style={styleMap(style)}` and any hardcoded essential props (semantic `tag`, `src`, `href`). Markdown-supplied attributes always win over theme defaults, and a slot's `style` never reaches the element. Inside `<Md>`, `rest` has already lost the values React cannot write (`writableProps` in `reactWith`); an attribute the renderer reads itself goes through `attributeText` or `attributeValue`. `mdContext` must never reach the VaneUI element: in a Server Component its props are serialized to the client, and `mdContext` holds functions.

#### Three ways for consumers to customize

**1. Prop on `<Md>`** — most common:

```tsx
<Md
  content={md}
  rendererTheme={{
    mdBlockquote: { primary: true },        // appearance only — keeps the quote bar
    mdCode:       { success: true },
    mdEm:         { italic: false, fontBold: true },  // bold emphasis instead of italic
    mdFence:      { tertiary: true },        // code-block wrapper — does NOT affect blockquote
  }}
/>
```

**2. A shared preset** — to share a theme across multiple `<Md>` instances, also from Server Components:

```tsx
const Doc = createMd().use({ rendererTheme: { mdCode: { primary: true } } });
<Doc content={a} />
<Doc content={b} />
```

**3. Wrap with `RendererThemeContext.Provider`** — client components only, with `Md` from `@vaneui/md/client`:

```tsx
"use client";
import { Md, RendererThemeContext } from "@vaneui/md/client";
import { defaultRendererTheme } from "@vaneui/md";

<RendererThemeContext.Provider value={{ ...defaultRendererTheme, mdCode: { primary: true } }}>
  <Md content={a} />
  <Md content={b} />
</RendererThemeContext.Provider>
```

The client `Md` uses the provider value as its base theme (it replaces the defaults, as the provider always did), then layers the `rendererTheme` prop on top via `mergeRendererTheme`. `createMd` from `@vaneui/md/client` builds on the client `Md`, so its builders inherit the provider too. The main `Md` and the main `createMd` ignore the provider.

Only elements Markdoc creates for a built-in renderer get `mdContext`. A built-in rendered anywhere else (inside a custom component in `config.components`, listed in the `vaneui` fence registry, or an element a tag's `transform` or a `transform` hook puts in an attribute value, nested ones too) gets none and renders with `defaultRendererTheme`, no highlight and no fence parser, under either entry.

#### Group-aware merge

`mergeRendererTheme(defaults, user)` is shallow-per-slot but **group-aware** for vaneui's mutually-exclusive prop categories. The group list is derived directly from `ComponentKeys` (vaneui's exported category map) so it auto-stays in sync with future vaneui categories. The authoritative set is whatever `ComponentKeys` exposes at runtime; the list below is illustrative and non-exhaustive: size, appearance, variant, shape, border, fontWeight, fontStyle, textDecoration, textTransform, gap, padding, ring, shadow, overflow, position, display, flexDirection, items, justify, wrap, listStyle, listPosition, hide, breakpoint, cursor, blur, focusVisible, pointerEvents, transparent, responsiveSizing, transition, whitespace, objectFit, validity, orientation, height, letterSpacing.

When a user sets ANY truthy key in one of those groups for a given slot, all sibling keys from the defaults are dropped before merging. So:

```tsx
// default mdBlockquote = { secondary: true, borderStart: true }
rendererTheme={{ mdBlockquote: { primary: true } }}
// final: { primary: true, borderStart: true }
//   secondary dropped (appearance group); border-related kept (different group)

rendererTheme={{ mdBlockquote: { border: true } }}
// final: { secondary: true, border: true }
//   borderStart dropped (border group); appearance kept

rendererTheme={{ mdBlockquote: { primary: true, border: true } }}
// final: { primary: true, border: true }
//   both groups cleared
```

This is why a consumer's `primary: true` doesn't end up on the JSX alongside the default's `secondary: true` (which would force vaneui's `pickFirstTruthyKeyByCategory` to resolve by ComponentKeys order rather than consumer intent).

#### What's NOT in the renderer theme

Genuinely dynamic per-render logic that can't be expressed as static defaults stays in the renderer:

- `MdHeading` — level (1–6) → size (`xl`–`xs`) mapping
- `MdList` — `ordered` attribute → `listDecimal`; a bullet list names no marker, because `List` draws one of its own on each level and a marker prop would stop that; `start` (the first number of an ordered list that does not start at 1) → the `<ol start>` attribute
- `MdImage` — `src`, `alt`, `title` come from Markdoc node attributes
- `MdLink` — `href`, `title` from Markdoc

A consumer can still override the *non-dynamic* visuals on these via `rendererTheme.mdHeading: { fontMono: true }`, `rendererTheme.mdList: { uppercase: true }`, etc.

#### Two-axis customization model

| Customization scope | Where to set it |
|---|---|
| All `<Card>` components in your app should have shadows | vaneui's `<ThemeProvider themeDefaults={{ card: { main: { shadow: true } } }}>` |
| Markdown blockquotes specifically should have a different style | `<Md rendererTheme={{ mdBlockquote: { ... } }}>` |
| Markdown code blocks specifically (not inline code) | `<Md rendererTheme={{ mdFence: { ... } }}>` |
| Inline `code` only | `<Md rendererTheme={{ mdCode: { ... } }}>` |

The two systems compose cleanly: `rendererTheme` sets JSX props on the underlying VaneUI element, and vaneui's `ThemeProvider` continues to fill in any other defaults that aren't set as JSX props.

## Exports

- `@vaneui/md` — `Md`, `createMd`, all `Md*` renderers, `defaultNodesConfig`, `defaultComponents`, `defaultTagsConfig`, `renderSpec`, `expandShorthand`, `collapseShorthand`, `splitBlocks` (its second argument, like that of `useMdStream`, takes `tagSyntax`), `defaultRendererTheme`, `mergeRendererTheme`, types (incl. `MdRenderContext`). Safe to import from React Server Components.
- `@vaneui/md/client` — `Md` (context-aware), `createMd` (builders on the client `Md`), `MdStream`, `useMdStream`, `RegistryContext`, `ParserContext`, `HighlightContext`, `SanitizeContext`, `RendererThemeContext`. `dist/client.*` gets a `"use client"` banner and imports the chunk it shares with the main entry.
- `@vaneui/md/yaml` — `parseYamlFrontmatter` (one-line wrapper over `yaml.parse`). `yaml` is an optional peer dependency.
- `@vaneui/md/include` exports `resolveIncludes`, `resolveIncludesAsync`, `IncludeError` and their option and error-code types. **Node only** (imports `node:fs` / `node:path`, marked external in `rollup.config.mjs`); keep it out of `src/index.ts`, which `include.test.ts` checks by walking the browser entries' import graphs.
- `@vaneui/md/spec` — `renderSpec`, `expandShorthand`, `collapseShorthand`, `sanitizeSpecProps` and the `ComponentSpec`, `ComponentRegistry` and `RenderSpecOptions` types. Server-importable (`server-entry.test.ts`).
- `@vaneui/md/shiki`, `@vaneui/md/prism` — the highlight adapters and their presets (`shikiHighlighter`, `shikiPreset`, `prismHighlighter`, `prismPreset` and their option types).
- **Internal modules** are not exported from any entry: `src/attributeValue.ts`, `src/comments.ts`, `src/eachNode.ts`, `src/fenceSpec.ts`, `src/include-paths.ts`, `src/include-blocks.ts`, `src/trimNewlines.ts`, `src/fenceCheck.ts`, `src/specComponent.ts`, `src/specError.ts`, `src/styleMap.ts`, `src/tagShapes.ts`, `src/tags.ts` and `src/tokenizer.ts`. `rollup.config.mjs` (`privateDeclarations`) drops their declaration files (and the tests') from `dist`, so `dist` holds only declaration files a public entry's declarations reach; a new internal module goes in that list. Every name an entry exports is listed in `public-api.test.ts`: a new export is added there on purpose, with the README and a CHANGELOG entry, and taking one away once it is on npm is a breaking change.
- `@vaneui/md/registry` — `defaultRegistry`, the safe VaneUI component allowlist (36 components), which it marks as library components when it loads (see the floor above). Pulled in only when imported, so consumers who don't render `vaneui` fences pay zero bundle cost.
- `@vaneui/md/charts` — `chartsRegistry` (the 13 charts of `@vaneui/charts` for `vaneui` fences) and `chartFenceProps` (the data props and the on/off props of the charts, for `allowedProps` under `strictSanitizePolicy`; a new prop of a chart goes in it, `charts.test.tsx` compares it with the types of the installed version). `@vaneui/charts` is an optional peer dependency (0.3 to 0.5: 0.1 has no `SegmentedBar`, and in 0.2 a `ScatterChart` throws on an axis given as a map), external in the bundle. A `ScatterChart`'s `x`, `y` and `size` are a key or a `{ key, label }` map (`keyOf`). Each entry checks and copies the fence props before the chart renders (a chart throws on a missing `x`, rows that are not maps or `format` options `Intl.NumberFormat` rejects) and renders `MdError` when the data it needs is missing. A chart writes the cell of its label column with `String(cell)`, so a label cell that is a map or a list (the `x` column of the x/y charts, a `ScatterChart`'s `label` and `group` columns, a `Heatmap`'s `y` column; `withLabelCells`) counts as missing, as in a row without that cell, and the rows are copied into maps without a prototype (`rowsOf`), so a column named `constructor` or `toString` reads only the row's own cells. An `aria-label` that is not a string or a finite number is dropped (`attributeValue`), and a `ScatterChart`'s `xFormat` and `sizeFormat` are checked like `format` (`formatOf`) and are in `chartFenceProps`. Before, a map whose `toString` is not a function in a label cell, a map as the `aria-label` of a chart with a data table caption and a rejected `xFormat` made the chart throw, so the whole document rendered nothing, and other values were written as junk labels (`[object Object]`, the text of `Object`). No hooks: the entry is server-importable (`server-entry.test.ts`).
- `@vaneui/md/styles` — the `.vaneui-md` prose-rhythm layer (`dist/styles/index.css`). **Rules-only**: it does NOT bundle `@vaneui/ui`'s CSS (that is a peer dependency the consumer already loads via `@vaneui/ui/css` or `@vaneui/ui/vars`), it only adds spacing rules that build on VaneUI's tokens (`--spacing`, `--gap`). Import it alongside your vaneui CSS to get the document rhythm; omit it to fall back to the raw block flow.

## Testing

Tests live in `src/tests/`:

**Md component & integration:**
- `md.test.tsx` — main rendering, frontmatter parsing, `vaneui` fence rendering, `expandShorthand` integration, fence edge cases, context isolation between instances, rich frontmatter types
- `partials.test.tsx` — partial sources (string, AST, `Node[]`), scoping and variables, the cross-render parse cache (incl. `MdStream`, no AST mutation, writable `preparePartials` entries, size-based eviction, the large-source skip, collision-free keys), missing / empty-file / cycle / depth errors (incl. reserved keys in `variables`), guarded recursion and structural cycle detection (key order, cyclic data with parent links, deep copies, identity for other objects), the render budget (block and inline fan-out, errors counted, shared across link text, new per transform and per `<Md>`), inline use (paragraph, heading, table cell and list item unwrapping, block-content error, link text without nested links, no DOM nesting warnings), `mdError` / `mdErrorInline` theming and custom `MdError`, validation, presets (incl. `__proto__`), transform and `MdStream` pass-through, the `include` fallback (unclosed, self-closing, closed, stray close, blockquote, inline, list item, code fences, `MdStream`), the self-closing parse rule (no-op for documents without those tags, skipped for overridden tags), `tags` overrides, and a `file` attribute that is not text (validated without an exception, the partial error naming no junk, rendered as an error in place, also on the `include` fallback)
- `stream.test.tsx`: `splitBlocks` (lists, quotes, tables, tags, unclosed tags, `include` / `partial`, frontmatter, link definitions, CRLF, exact slices, `tagSyntax: false`), `useMdStream`, and `MdStream` against `<Md>`: the same DOM for one source per cross-block feature (loose lists, conditions, reference links, frontmatter, fences, tables, partials, `vaneui` fences, presets, a `transform` hook, a document node without a wrapper), both rendered at once and at every step of a growing stream; one wrapper; unchanged blocks keep their DOM nodes and state, render once and are not highlighted again, also when `config` and `rendererTheme` are rebuilt with the same content; an earlier block renders again when a later link definition changes it
- `stream-fence.test.tsx`: `vaneui` fences streamed one character at a time (a Card, an Accordion, a chart in a Card, children written as a map, several roots, a fence in a list item and in a quote, a longer tilde marker, two fences, frontmatter, CRLF, elements named with `as` on components that render it, the untrusted preset) never show an error card and end equal to `<Md>`; with `parseYamlFrontmatter` and with a parser that returns the raw YAML value, for those and for child keys written word by word (a title and a flagged text, a grandchild in a Row, props on lines of their own, the verbose form, bare strings, a Card in a list item and in a quote), no key still being written shows as text at any step, and nothing the fence showed goes away before it closes (a chart, which redraws its axis labels, excepted); a bare string in a list, or a value on a line of its own, shows once a line break follows it and stays (top level, list item, quote); a drawn component mounts once; an AccordionItem opened mid-stream keeps its element and stays open; a stream that stops inside a fence keeps its last good content; a fence that is wrong shows its error once it closes; without a parser and for other languages the stream equals `<Md>` at every step
- `tag-errors.test.tsx`: unreadable tag syntax renders `MdErrorInline` with the message in a paragraph, heading, list item, table cell, link text, quote and strong text, and `MdError` on its own line (client and server markup, theme slots, custom error components, client `Md`, `MdStream`); a tag left open ends with its paragraph, heading, list item, table cell, link text, quote or nested list item, is reported by `Markdoc.validate` on the tag, and leaves fully closed documents exactly as `Markdoc.parse` reads them; `tagSyntax: false` (prop, preset, `parseMarkdown`, `tokenize`) leaves tags, variables, functions, annotations and partials as text while Markdown, frontmatter, code fences and `vaneui` fences keep working. Every test fails on a `console.error`, which is how React reports invalid nesting
- `attribute-values.test.tsx`: an attribute value React cannot write (a map whose `toString` is not a function, a list holding one, any other map or list, and from a frontmatter variable NaN and Infinity) set by plain Markdown on every node an annotation reaches (`id` on a heading, paragraph, list item, table, cell and code block; `colspan`, `rowspan`, `width` and `align` on cells; `language` and `content` on a code block) renders as without it, with the default config and `untrustedPreset`, through `<Md>`, the client `Md` and `MdStream` (also streamed), client and server markup; strings, finite numbers and booleans as before; `class` read by Markdoc; `headingAnchors` slugs a heading whose id is not text; `tagSyntax: false`; a `transform` hook that gives every built-in renderer's attributes such a value, or a `theme` that is not a component theme (a string, a number, a boolean, `null`, a map), which renders as without it while a real component theme is used; a hook's `className` or `class` that is not a string and `tag` or `as` that names no element (a number, a boolean, `null`, `undefined`, `""`, a map, a list) dropped on every renderer, alone and together, client and server markup, streamed, while a string class and a string or component `tag` keep working; `writableProps` directly, for `tag` and `as` alike and both at once; `{% tag="script" %}` and `{% as="script" %}` in plain Markdown change nothing; the renderers name their element with `tag` and write no `as`. Fails on any `console.error`
- `tag-shape-data.test.tsx`: variable data shaped like a Markdoc tag (`TAG_SHAPE_PAYLOADS` in `fencePayloads.ts`: script, iframe `srcDoc`, `dangerouslySetInnerHTML`, meta refresh, base, form, style, `on*` attributes, a built-in renderer by name, bad `name`, `children` or `attributes`, a shape in the children or an attribute of a harmless one, one that holds itself, 200 deep) renders exactly as the same document with plain data (`PLAIN_DATA_YAML`), no forbidden element or attribute, at every site the Markdown reads it (inline, own line, heading, annotation, list item, table cell, link text, bold, quote, condition, function result, code block `content`, a block and an inline partial's `variables`), from a YAML frontmatter, the `frontmatter` prop, `config.variables` and a preset, inside a list or a map, with the default config, `untrustedPreset` and `strictSanitizePolicy`, through `<Md>`, the client `Md` and `MdStream` (also streamed), client and server markup; values only JS can give (no prototype, 5,000 deep); an attribute of an app's own tag; under `headingAnchors`, `rewriteLinks` and a `visit` hook; real tags from a hook, a tag's `transform` and a second copy of Markdoc keep rendering, and a hook's real tag holding such data renders without it; such data inside a React element a hook puts in an attribute (among its props and children) renders no forbidden element, while the element keeps its type, key and ref, an element built while the hook runs during render does not overflow, one with several children logs no key warning, and a real Markdoc tag inside it renders; data that holds itself (YAML alias) as an attribute and as content. Fails on any `console.error`
- `transform-result.test.tsx` (helpers in `variableSites.ts`, shared with `tag-shape-data.test.tsx` and `class-instance-data.test.tsx`: `failOnConsoleError`, `sameDom`, `expectInert`, client and server markup, the places Markdown reads a variable): a `transform` hook that returns a copy of the tree (a JSON copy, a structured clone, a spread root) renders without an error, at the default level and with `untrustedPreset`, through `<Md>`, the client `Md` and `MdStream` (streamed one character at a time), client and server markup; tag-shaped data a hook adds to the copy renders no forbidden element or attribute; a hook that rebuilds the copy's tags with `new Markdoc.Tag` renders as without the hook; a root that is no tag (`{}`, `{a: 1}`) renders as nothing, a list of real tags renders them. Fails on any `console.error`
- `class-instance-data.test.tsx`: variable data that is a class instance (a `Date`, `Set`, `Map`, `RegExp`, `Error`, `URL`, `WeakMap`, `ArrayBuffer`, a boxed number or boolean, a promise, an app class, a function, a symbol; YAML `!!timestamp`, `!!set`, `!!omap`) read at every site, from a YAML frontmatter, the `frontmatter` prop, `config.variables` and a preset, alone and inside lists and maps, renders with no error and no `[object` text, client and server markup, through `<Md>`, the client `Md` and `MdStream` (also streamed); Set and Map members shaped like a Markdoc tag never render; YAML's explicit tags in a `vaneui` fence (`CLASS_INSTANCE_FENCE_PAYLOADS` in `fencePayloads.ts`: a date as `title`, `aria-label`, `data-*` or a Link `href`, a map as `title`, binary data as a Text value or `title`) are dropped at the floor and with `untrustedPreset`, also streamed. Fails on any `console.error`
- `tag-nesting.test.tsx`: 100, 101, 500 and 5,000 unclosed inline tags in one paragraph return in under a second through `parseMarkdown`, `<Md>`, `MdStream` and a Markdown-string partial (also in link text, a heading, a list item and a table cell), with the tags past the limit shown as text; `guardInlineNesting` on `markdoc-0.5.10` (the last release with the endless loop, a dev-only alias) with a control run that shows the loop. Every call that could loop runs under `runWithTimeout` (`runWithTimeout.ts`, a `vm` watchdog), so a regression fails a test instead of hanging the run: Jest's own timeout cannot stop synchronous code; 99 to 500 unclosed block tags keep the Markdown after them (also in `MdStream` and a partial, 99 parse exactly as `Markdoc.parse`); emphasis nested 100 to 10,000 levels deep renders with the levels past 100 as text, in a heading, link text, list item, table cell, `MdStream` and a partial; values nested deep in tag syntax (lists and maps 2,000 to 100,000 deep in an annotation, a function argument, a partial's `variables` and an app tag's attribute, function calls 4,000 deep inline and in a condition, an unclosed list 100,000 deep) return in under two seconds and render a nesting error in place (`MdErrorInline` inline, `MdError` on its own line) with the paragraph after it, with `untrustedPreset`, in `MdStream` (also fed in pieces of 97 characters, ending equal to `<Md>`), in a Markdown-string partial and in server markup; 50 levels deep render and parse exactly as before; in a code block (a tag in the content 20,000 deep, a function argument 3,000 deep, an info annotation 3,000 and 20,000 deep, also in a list item, a quote and a Markdown-string partial) the code shows as written in its `js` block with no error card and no id, through `<Md>`, `untrustedPreset`, the client `Md`, `MdStream` (also fed in pieces) and server markup, `Markdoc.validate` reports a `fence-tag-error` or a parse error about the nesting, and `splitBlocks` returns the fence as written; tag openers whose tag ends far down (lines that each open a variable with a `%}` on the last line, plain, in list items and in a quote, and lines of `{%{%` with a `"%}` at the end) tokenize exactly as a plain `Markdoc.Tokenizer` reads them, with the depth error where a tag holds more than 100 later openers; timing tests: 5,000 lines that each open a tag, 5,000 lines of each of those far-down shapes, 5,000 unclosed openers in one paragraph and a code block holding 5,000 of them make `parseMarkdown` (and on the lines `splitBlocks`) take at most 1.5 times as long as `Markdoc.parse` (the median of three runs under the watchdog). Like the render budget test in `partials.test.tsx`, a timing test can fail under heavy load; run it alone before treating it as a regression
- `include.render.test.tsx`: resolved include content rendered through `<Md>`, including an include inside a list item (whose included code keeps its tab), one inside a blockquote, and a closing fence added for an included file left inside a fence
- `md.renderer-theme.test.tsx` — `rendererTheme` prop / `RendererThemeContext` / `mergeRendererTheme`: regression tests for default visuals, per-renderer override coverage (every plumbed slot, including `mdErrorInline` and that `mdError` card props never reach it), group-aware merge for size/appearance/variant/shape/border, multi-instance isolation, prop-vs-context-provider precedence and provider inheritance on the client `Md`, client `createMd` and `MdStream`, all five contexts provided by the client `Md`, the main `Md` ignoring a provider, `mdContext` reaching only built-in renderers and never a VaneUI component or the DOM, the `vaneui` fence error theme, stable renderer types across re-renders, a `style` in a slot never reaching the element, and a built-in renderer element (`MdCode`, `MdBlockquote`, `MdFence`, with one child and several, nested in a span, in another component's prop, in a list) that a tag's `transform` or a `transform` hook puts in an attribute value, built before or while `<Md>` renders: it keeps the package defaults, no highlighter, and renders exactly as on its own, while the document's own nodes take the theme, through `<Md>`, the client `Md` (prop and provider) and `MdStream` (also streamed one character at a time), client and server markup, with no React warning
- `package-exports.test.ts` (node environment): the `./styles` entry of the `exports` map keeps its `types` targets and its top-level `default`; the versions of `@vaneui/charts` in the peer range start at 0.3, have no gap, go up to the installed one, and are the ones the README and `package-lock.json` name
- `public-api.test.ts` (node environment): every JavaScript entry of the `exports` map is built from one source file (read from `rollup.config.mjs`) for `import` and `require`, and exports exactly the names of its public API, types included (`PUBLIC_API`), with none of the package's plumbing (`specError`, the fence check). After a fresh `npm run build` (skipped while `dist` is older than the sources) it also checks the built package: `dist` holds only declaration files a public entry's declarations reach, each entry's `.d.mts` and `.d.cts` declare exactly its public names, and each built entry exports no other name at run time
- `server-entry.test.ts` — walks the import graphs of `src/index.ts` and the other server-importable entries (helper: `importGraph.ts`, shared with `include.test.ts`) and fails if any reachable module uses `createContext`, a `use*` hook, `memo` or a class component, or if the main entry loads a package other than Markdoc, `@vaneui/ui` and React
- `md-nodes.test.tsx` — individual node renderers; `components/` holds one file per renderer, among them where an image stands (`MdImage.test.tsx`: on the line next to words, a badge row, alone, streamed, a display set in the theme) and the marker and start of a list (`MdList.test.tsx`)
- `block-spacing.test.tsx` (helper `blockSpace.ts`, which works the space above a block out of `src/styles/index.css`, since jsdom has no layout): every block kind has the space of the stylesheet, a table, an error card and the frontmatter error card included, and the blocks in a list item have `--md-item-space` between them while the words of a sentence get none
- `renderer-visuals.test.tsx`: no renderer writes a visual prop or a class of its own (it reads their sources), every class on the page is one of the installed `@vaneui/ui` stylesheet or a `vaneui-md` name, the error card takes a class from the theme and one given to it, the document takes a gap from the theme without a warning
- `comments.test.tsx`: HTML comments in every place are left out by `<Md>`, the client `Md` and `MdStream`, stay in code, never flash while they stream, and hide neither the text next to them nor later paragraphs; one without an end is hidden in a stream until a blank line or the end of its list item or quote, after which every step equals `<Md>`, and takes `MdStream` at most 3 times as long to read as `<Md>`; a comment in variable data stays; `resolveIncludes` leaves a tag in a comment alone; a byte order mark before a heading, a list, a fence and a frontmatter
- `fence-content.test.tsx`: numbers and booleans as content, children written as a map and several roots in a `vaneui` fence, in every renderer at the floor and with `untrustedPreset`; prop maps and chart rows with capital keys stay data; `Divider`, `Img`, `Progress` and `Spinner` print no `true`, `false` or number, also streamed and under another name, while every other component of `defaultRegistry` does; `collapseShorthand` keeps what is among the children
- `deep-list-data.test.tsx`: a variable, a frontmatter value or a hook's data that holds lists 200 and 20,000 levels deep renders as an empty list does, at every site, next to an image, with `headingAnchors` and `rewriteLinks`, at the default level and with `untrustedPreset`, through `<Md>`, the client `Md` and `MdStream` (also streamed, with a `vaneui` fence after it), client and server markup; an image next to a word in lists stays on the line at every depth the word shows at. Fails on any `console.error`
- `highlight.test.tsx`: the `highlight` hook and its `meta` argument (annotations next to it, `tagSyntax: false`, a preset, a custom `MdFence`, a stream)
- `preset.test.tsx`: merging of presets, and their styles as written in server HTML on React 18 and 19, where they cannot end the `<style>` element
- `public-types.test.tsx` (helper `typeProgram.ts`, which compiles a source with the package's own options): what `config.nodes` accepts and refuses, and which slots of `MdRendererTheme` offer `tag`
- `md.theme-defaults.test.tsx` — default theme behavior
- `md.theme-extraClasses.test.tsx` — extraClasses prop propagation
- `md.theme-override.test.tsx` — themeOverride behavior
- `md.theme-structure.test.tsx` — theme structure validation

**Module-level units:**
- `highlightBackground.test.tsx` (Shiki mocked): the code block card takes `HighlightFn.background` (Prism and Shiki themes, a language without a grammar, Shiki's plain fallback in the theme colors, custom engines with and without one, client `Md`, `MdStream`, fence theme props kept); a code block `style` that is not a map is dropped and a map kept, on every highlighter path, client and server markup, streamed
- `prism.test.tsx`, `shiki.test.tsx` (Shiki mocked): the highlight adapters, including that line breaks at the end of the code are dropped and that 80,000 blank lines before the last line are trimmed in well under a second (under `runWithTimeout`)
- `transform.test.tsx`: the `transform` hook helpers; `headingAnchors` ids (ASCII headings keep the ids of the earlier slug, letters and digits of any script, inline code text, numbered repeats that never collide, ids set in the document, empty slugs, a custom `slug`, link mode, the same ids on every render, `prefix` and two documents on one page, a number id set in the document counted among the ids in use, also streamed)
- `readme-fences.test.tsx`: every Markdown example in the README that holds a `vaneui` fence renders its components with the setup the README gives (no error card, no YAML shown as code)
- `yaml.test.tsx` — `parseYamlFrontmatter` direct: normal/empty/null/string/array/number/malformed inputs
- `registry.test.tsx` — `defaultRegistry` allowlist: safe components present, callback-required components absent, every entry is a valid component type
- `charts.test.tsx` (helper `chartProps.ts`, the props the installed `@vaneui/charts` declares) — `chartsRegistry` in fences: every chart of the installed version is in it, every chart from YAML (marks and data table), `SegmentedBar`, axes and series named with `{ key, label }`, `sizeFormat`, every prop of every chart under the strict policy with `chartFenceProps`, which open nothing else, shorthand flags, charts inside layout fences, invalid fences render an error card and keep the document, bad `format` / locale / colour dropped, strict policy with and without `chartFenceProps`, `MdStream` equal to `Md`. Fails on any `console.error`
- `include.test.ts`: `resolveIncludes` / `resolveIncludesAsync` (node environment): every tag form, blockquote prefixes, relative / nested / root-relative paths, the `include-paths` helpers under `path.win32`, frontmatter, BOM and CRLF, indentation and tab expansion, fences in containers and unclosed fences, fence and lazy-line cases cross-checked with `Markdoc.Tokenizer`, seeded fuzz tests (tag lines outside Markdoc's fences, and the same fenced code in an included file as standalone, both also with comments, compared with `tokenize`), a fence that starts after a comment, tabs in included code, linear-time checks on 100k-character lines and on 32,000 lines of `<!--` and `-->` in 15 shapes (at most 10 times the same lines without comments), `maxIncludes` and the read cache, `maxOutputLength`, `extensions`, cycles, depth, root and symlink escapes (symlinked roots, real-path cycles, `checkRealPaths`), option validation, `onError` / `onInclude`, the `IncludeError` brand (incl. proxies and getters), and that the browser entries never import `node:` built-ins or `src/include.ts`. Symlink and case-insensitive tests are skipped where the file system lacks them.
- `inherited-keys.test.tsx`: `constructor`, `toString`, `__proto__`, `valueOf` and `hasOwnProperty` as a fence `component` (top level and nested), as a tag, function, partial and variable name; registry entries that are not components; object-valued variables render nothing
- `spec.test.tsx` — `renderSpec` direct: null/undefined/string/missing-component/unknown-component/non-map/depth-cap, children-resolution priority, depth-0-gates-shorthand; `sanitizeSpecProps`: the floor in every spelling, the `tag` allow-list, `as` giving what the same `tag` gives under its own name (safe and refused names, values that are not strings, both at once, every policy), `allowedTags`, and either name in `allowedProps` or `blockedProps`, covering both, `__proto__` keys, allow-list mode (`knownPropsOnly`) and widening it with `allowedProps` / `allowedTags`, URL props (control characters and whitespace in the scheme, every URL-bearing attribute, `srcSet` / `ping` lists, array values, with and without a policy), `style` and `className` of the wrong type (dropped, a list joined, the document still renders), a `style` map with keys React cannot set or values it cannot write (those declarations dropped, the others kept, a map without a prototype applied, client and server markup, `MdStream`)
- `sanitize.test.tsx` (jsdom) and `sanitize.server.test.tsx` (node environment, `renderToStaticMarkup` / `renderToString`): every payload in `fencePayloads.ts` (script, iframe `srcDoc`, style, meta refresh, base, form, event handlers, `dangerouslySetInnerHTML`, `__proto__`, each forbidden `tag` in several casings, and every one of these with `as` in place of `tag`, `AS_PAYLOADS`) renders no forbidden element or attribute, at the floor and with `untrustedPreset`, in a client render and in server HTML, on the installed components and on components that render their `as` (there also streamed one character at a time); `asRegistry.ts` (helper, shared with `spec.test.tsx`, `fence-prop-values.test.tsx` and `stream-fence.test.tsx`) builds those from `defaultRegistry`, since the installed `@vaneui/ui` does not know `as` and writes it as an attribute; each `TAG_SHAPE_PAYLOADS` value read from the frontmatter renders server HTML equal to plain data's, also with `strictSanitizePolicy`; `Object.prototype` names as `tag` and `as`; trusted fences (`className`, `id`, `style`, a safe `tag` or `as`, a custom registry component's own props) render as before; what passes and what is dropped at the untrusted level; `tag` and `as` as one prop under a policy
- `fence-prop-values.test.tsx`: a `vaneui` fence prop that cannot be turned into text (`TEXTLESS_PROP_PAYLOADS` × `TEXTLESS_VALUES` in `fencePayloads.ts`: `title`, `aria-label`, `data-*`, `alt`, `width`, `lang`, `target`, `id`, nested and verbose) is dropped at the floor and with `untrustedPreset`, client and server markup, `MdStream` included; ids that are not a string or a finite number are neither key nor prop; a chart's `aria-label` and `title`; an app component still gets plain maps and lists; `sanitizeSpecProps` and `renderSpec` directly; streamed one character at a time. A prop a component renders as content (`ListItem` `icon`, `Blockquote` `cite`) holding a map or a list holding one is dropped while text and numbers render; a `theme` prop on each of the 36 components of `defaultRegistry` is dropped, while an app component keeps its `theme` and look-alike names pass; both at the floor and with `untrustedPreset`, client and server markup, streamed. An `as` that names no element, or none a fence may use (`AS_PROP_PAYLOADS` × `NOT_AN_ELEMENT_VALUES`: a refused name, a number, a boolean, a map, a list, a tag shape, a class instance), is dropped on components that render their `as` and on the installed ones, which render as without it, at both levels, client and server markup, streamed. Fails on any `console.error`
- `chart-cell-values.test.tsx`: a chart label cell that is not text (`CHART_CELL_PAYLOADS` × `NOT_TEXT_CELL_VALUES` in `fencePayloads.ts`: the `x` column of the x/y charts, a `ScatterChart`'s `label` and `group`, a `Heatmap`'s `y`, as a map, a list, `{}` and `{toString: 1}`) renders as a row without that cell, with no error card and no `[object` text, the paragraph after the fence included, at the floor and with `chartFenceProps` under the strict policy, through `<Md>`, the client `Md` and `MdStream`, client and server markup; cells that are text as before; a chart's `aria-label` that is not text dropped on every chart of `chartsRegistry`; label columns named after inherited properties (`constructor`, `toString`, `__proto__`, `hasOwnProperty`, `valueOf`) give empty labels, not the source of a function; a `ScatterChart`'s `xFormat` that `Intl.NumberFormat` rejects dropped and a valid one kept, at the floor and under the strict policy; the text a chart writes from props its entry checks already (series, reference and column labels, `strings`, `format`, item labels); chart fences streamed one character at a time. Fails on any `console.error`
- `style-prop.test.tsx` (helpers in `styleProps.ts`): a `style` given to every built-in renderer, by a `transform` hook, by an app's own node from a Markdown attribute, and to each renderer on its own outside `<Md>`: one that is not a map (a string, a number, a list) is dropped, a map with keys React cannot set (`hasOwnProperty`, digits, no prototype) or values it cannot write loses those declarations and keeps the others, a table header cell keeps its column width unless the map sets one and drops a width React cannot write (with the default config and `untrustedPreset`); `<Md>`, the client `Md` and `MdStream` (streamed), client and server markup. `styleProps.ts` makes jsdom throw on an indexed style as a browser does (`browserStyleDeclarations`)
- `direction.test.tsx` (helper `textAlign.ts`, which reads the class the installed `@vaneui/ui` emits for `textStart` and the other alignments, also used by `components/MdText.test.tsx`): under a `dir="rtl"` host, inline code and code blocks read left to right on every highlighter path, and inline code is isolated (also in a left-to-right document, outside `<Md>`, in server markup, streamed, and under a theme slot, a provider, a preset or a `style` that is not a map), checked against the installed `@vaneui/ui` stylesheets; the quote bar sits on the inline-start side; paragraphs, headings, quotes, table cells, errors and fence text start at the reading start, also streamed

**What a new test must cover**, learned from the bugs that reached users:

- Stream it, not only render it: a change to how a node renders is also fed to `MdStream` one character at a time, with a check at every step (no error card, nothing that disappears and comes back) and the final DOM equal to `<Md>`'s (`sameDom` in `stream-fence.test.tsx`). To test a fence mid-key, use a parser that returns the raw YAML value: `parseYamlFrontmatter` turns a half-typed key into `{}`.
- Every sanitizer rule gets payloads in `fencePayloads.ts`, run at the floor and with `untrustedPreset`, in a client render and in server HTML, in every spelling of the prop name, as a list and with whitespace and case inside the value. A payload that names an element with `tag` gets its `as` twin (`AS_PAYLOADS` derives it), run with `asRegistry` too.
- Anything that writes ids or anchors is tested with two `<Md>` (and two `MdStream`) on one page.
- Code, quote bars and anything with a side render under a `dir="rtl"` host on every code path (no highlighter, Prism, Shiki, custom, the `vaneui` fallback): `direction.test.tsx`.
- No bare text in a box: every message sits in a typography component, which is what breaks a long token (`error-wrap.test.tsx` walks the text nodes). Every tab stop has a role and a name and no renderer adds a landmark (`codeScroll.test.tsx`).
- A shipped color set inline (a highlighter theme) has its WCAG ratio computed against its background in Jest (`prism.test.tsx`).
- A new documented fence shape gets an example in the README, which `readme-fences.test.tsx` renders.
- The "render budget" timing test in `partials.test.tsx` and the timing tests on tag openers that never close or close far down in `tag-nesting.test.tsx` can fail under heavy load; run them alone before treating a failure as a regression.

Run with `npm test` (includes `type-check` as a prerequisite).

`jest.config.js` sets `testMatch` to `src/tests/**/*.test.[jt]s?(x)` so source files with bare names like `spec.ts` aren't accidentally picked up as tests. It also sets `testEnvironmentOptions.customExportConditions: ['node', 'node-addons']` so jsdom resolves the `yaml` package's Node CJS entry instead of its browser ESM entry (Jest 29 + jsdom can't load the latter).

## Relationship to Other Projects

- **`@vaneui/ui`** ([vaneui/vaneui](https://github.com/vaneui/vaneui)) — peer dependency. Any VaneUI component API change may affect this project. See its [CLAUDE.md](https://github.com/vaneui/vaneui/blob/main/CLAUDE.md) for VaneUI conventions (boolean props, theme system, sentence case, etc.).
- **vaneui.com docs site** ([vaneui/web](https://github.com/vaneui/web)) — consumer. Uses `@vaneui/md` to render documentation markdown. When adding new node renderers, check if the site exposes them via `DocsMarkdown.tsx`.

## Conventions

- Follow VaneUI boolean props API in component implementations — use `<Card>` not `<div>`, `<Text>` not `<p>`, etc.
- **Comments are one line.** A comment has at most 120 characters and says only why, when the code cannot. Make the code clear first: a better name, a small function. No history, no measurements, no retelling of the code; those go in the commit message. A JSDoc has one line for its text and one per tag. `npm run check:comments` (part of `npm test`) fails on a longer one.
- Custom renderers should be thin — delegate to VaneUI components for styling
- Keep Markdoc node configs simple; push complexity to the React component
- **No hardcoded visual props on Md* renderers.** Visual defaults (size, appearance, variant, shape, border, font-style, etc.) MUST live in `defaultRendererTheme` — never as JSX props on the underlying VaneUI element. The same goes for a class: no Tailwind class in a renderer, only a `vaneui-md-*` name the stylesheet uses (`renderer-visuals.test.tsx` checks both). The space around a block comes from `src/styles/index.css`. Renderers spread `theme.<slot>` from `rendererThemeOf(mdContext)`. Only semantic essentials (`tag` for `<em>`/`<strong>`/`<s>`, never `as`, its new name, which the `@vaneui/ui` releases at the low end of the peer range do not know; `src`/`href` from Markdoc node attributes) and dynamic per-render logic (`MdHeading`'s level→size mapping, `MdList`'s ordered→decimal) belong as JSX props.
- When adding a new Md renderer: add a slot to `MdRendererTheme` named `md{ComponentName}` (e.g., `mdBlockquote` for `MdBlockquote`), decide whether it needs a default in `defaultRendererTheme`, take `mdContext` out of its props and read the slot via `rendererThemeOf(mdContext)` (never `useContext`: the main entry must stay server-safe), take `style` out of its props and pass `style={styleMap(style)}` after its spreads (a slot's `style` is not applied), write an attribute it reads itself only as text (`attributeText` / `attributeValue` from `src/attributeValue.ts`; `<Md>` already drops the values React cannot write from the rest), register it in `defaultComponents` so `<Md>` passes it `mdContext`, and add a per-renderer override test in `md.renderer-theme.test.tsx`.
- Tests should cover: default rendering, config override behavior, theme propagation, **per-renderer slot override via `rendererTheme`**.
- For `vaneui` fence examples in docs and tests, prefer the **shorthand form** (`Card primary: …`) over the verbose form (`component: Card`, `primary: true`, …). Show the verbose form only when illustrating the `component`-key escape hatch or when a feature genuinely requires it.
- **Done means checked in a browser on a phone and in dark.** The Jest tests run in jsdom, which has no layout and no colors, and the bugs this package shipped were layout ones: a code block or inline code wider than a phone's column, a table that pushed the page sideways. A change to how a node renders (code, tables, fences, lists, quotes) is checked in a real page before it is released: build the package, install the build into a vaneui.com checkout (`npm install --no-save ../md` in `../web`), `npm run build` there and run its audit on the pages that show the change (`node scripts/audit-site.mjs --start --only /docs/...`), which checks 1280 to 320px in light and dark. Add a docs or test page with the case to the site when none shows it.
- **Fix the family.** Before closing a bug, name the mistake (a renderer that sets a default as a JSX prop, a style that only holds outside a table, a wrapper that drops `mdContext`) and look for it in every renderer that shares it; fix or test each one in the same change.
- Record every change a consumer can notice in `CHANGELOG.md` under `Unreleased` (Security, Changed, Added, Fixed), saying what happened before the change. A release moves that section under its version with the date of the release commit. The changelog ships in the package (`files`). When a release moves or removes an export, add an upgrade note to the README, like "Upgrading from 1.2".

## Three roles: tests, code, review

A change to `src/` is written by three agents (`.claude/agents/`), each in a fresh context with only
the tools its job needs, because one agent that writes the code, its tests and its checklist shares
its own blind spots with all three:

1. **`test-writer`** writes the tests first, from the ask, the test list above and
   `.claude/checklist.md`, and shows that each fails on the current code. It edits test files only
   (`src/tests`, `*.test.*`).
2. **`implementer`** makes those tests pass. It cannot edit a test; a test it thinks is wrong goes
   back to the test writer.
3. **`reviewer`** reads the diff against `.claude/checklist.md` in a fresh context, runs the checks
   and returns a verdict. It is read-only. A merge to `main` waits for its `pass`; so does `prod`.

`.claude/hooks/role-guard.mjs` holds each role to its files. As a `PreToolUse` hook in each agent's
frontmatter it refuses the plain ways to write outside the role's files (the edit tools, redirects,
`cp`, `mv`, `rm`, `sed -i`, `tar`, `rsync`, editors; a folder as a whole only when every file in it
is the role's; a glob by the files it matches now; a path or a command named only when the command
runs, and the files `xargs` adds), git commands that change history, `gh` and `curl` calls that
change GitHub (also through `npx`, `npm exec`, `find -exec` and the other wrappers), package installs
(`npm ci` and a bare `npm install` too), more writing commands (`sort -o`, `sponge`, compressors,
archivers, `awk -i inplace`) and `--fix` runs. The test configuration belongs to the test writer, and no role edits the gate itself
(everything under `.claude` but the rules, `.mcp.json`, `.github/`, the release check, `.npmrc`,
any `.gitattributes`), nor `node_modules`. Start a role at the repository root: its
hook runs `node .claude/hooks/role-guard.mjs` from there and refuses every call when it cannot run.

A script can still write anywhere, so the main session checks each role's work with one copy of the
guard, taken from `HEAD` before the first role, which no role can change, and commits that role's
work on its own right after:

```bash
git fsck --no-dangling --no-progress  # must print nothing: a rewritten object changes what git show returns
guard="$(mktemp -d)/role-guard.mjs"
git --no-replace-objects show HEAD:.claude/hooks/role-guard.mjs > "$guard"
[ "$(git hash-object "$guard")" = "$(git rev-parse HEAD:.claude/hooks/role-guard.mjs)" ] && sha256sum "$guard"
node "$guard" snapshot                # before each role, with nothing uncommitted; prints a digest
node "$guard" verify code <digest>    # after it (tests, code or review)
```

The copy sits in the temporary directory, where roles may write, so `sha256sum "$guard"` must print
the first sum again before every `snapshot` and `verify`. `snapshot` refuses a tree with uncommitted
changes or an object store that fails `git fsck`, and empties the caches the checks read
(`*.tsbuildinfo`, `.eslintcache`, `.cache`, the caches in `node_modules`, and Jest's and tsx's caches
in the temporary directory), so the next role and the reviewer run the checks without
anything a role left there.

`verify` first compares, without running any program, what git runs or reads (the git program the
snapshot found on `PATH`, and everything under `.git` but objects, refs and logs: config, hooks,
info, a merge or rebase left in progress), the files outside the repository that git, npm, the shell
and Claude Code read (git's and npm's global settings and the files they include, shell startup
files, Claude settings, agents, skills, commands, hooks and `CLAUDE.md` files in the home folder and above
the repository, the programs on `PATH`), the work tree and the root `node_modules`. Only when none of
those changed does it run git, by that program's absolute path with fsmonitor and hooks off, for the
index, every ref (replace refs too), `git fsck` and the git status of the checkouts next to this one.
It hashes every file of the work tree, tracked, untracked and ignored alike, a `node_modules` below
the root too, so neither git's stat cache, an index flag nor a `.gitignore` hides a change from it,
and it lists a new file that git ignores. It compares the root `node_modules` package by package
from the size, change time and mode of each file, and the `scripts` of `package.json`. It leaves out
`.git`, log files and the caches. In what the checks write (`GENERATED` in the guard, the coverage and
test reports) it hashes only the files a check loads from anywhere: a test or a mock there fails, and
the rest are listed. It lists apart, for the main session to read: a file the build rewrites
(`BUILD_OUTPUTS`, kept only when the change is meant), the files that steer the checks and the roles
(`CLAUDE.md`, `package.json`, `package-lock.json`, `.claude/rules/`) and a change in the git status
of the checkouts next to this one. It does not see other files outside the repository, a process a
role left running or a push. The roles run with the session's credentials,
so this is a guard against a role straying from its job, not a sandbox. The main session hands the
work from one role to the next and does not write the code or the tests itself.
`node --test .claude/hooks/role-guard.test.mjs` tests the guard. Changes to tests, docs or tooling alone skip the implementer.

**Before prod**, the reviewer reads everything the version ships (`<previous tag>..HEAD`) and its
verdict is saved word for word as `.claude/reviews/<version>.md`. `npm run check:review` (a step of
`npm-publish-stable.yml`) refuses to publish without that record, without `Verdict: pass`, when its
`Range:` does not run from the previous release (the highest stable version below this one on npm,
and its tag) to the reviewed commit, or when anything but the release files (the CHANGELOG, the README, the review records
and the `version` fields) changed after the commit it names. The record holds exactly one `Commit:`
line with the full 40-character id, one `Verdict:` line and one `Range:` line. The workflow runs the
check in a job of its own before anything of the release commit runs (no install, test or build),
with Node and git alone, and only when the check is the same file in the reviewed commit; publishing
waits for that job. A release commit that rewrites the workflow itself still runs its own workflow:
a branch ruleset on `prod` on GitHub is what stops that. Merges to `main` are made locally, so their
gate is the main session's rule: no merge before the reviewer's `pass` on the branch, with the
verdict in the pull request. An alpha published from
`main` is not gated.

## Nothing private in GitHub content

Nothing private goes into anything pushed to or posted on GitHub, in public and private repos alike: code comments, committed files, commit messages, branch names, PR titles and descriptions, PR / issue / review comments, and releases and release notes.

- No personal data: no real names, email addresses or phone numbers of the user or anyone else. GitHub `@handles` are fine, and so are author bylines and credits the repo publishes on purpose.
- PR attribution keeps only the `claude-projects-attribution` marker line. Drop the `_Requested by **<name>**_` line and its project thread link, even when the session's PR instructions include them.
- No claude.ai session, thread, project or artifact links; in a public repo, no links into private repos, dashboards or docs.
- No local paths: no absolute drive or home-directory paths, temp or scratchpad dirs, or Claude project-file paths (`/mnt/project-files/...`). Use repo-relative paths, or `../<repo>` for a sibling checkout.
- Commit messages carry no `Claude-Session:` trailer.

Generic locations such as `~/.claude/` are fine; the rule covers real paths from a contributor's machine.

## Agent Delegation (REQUIRED)

When a task matches below, you **MUST** delegate to the matching agent (see "Three roles" above):

| Task Pattern | Agent | Why |
|-------------|-------|-----|
| Writing the tests for a change to `src/` (Markdoc config, a renderer, a tag), before its code | `test-writer` | Spec-first from the ask and `.claude/checklist.md`; edits tests only |
| Writing the code that makes them pass | `implementer` | Cannot edit tests |
| Gate before a merge to `main` and before `prod` | `reviewer` | Read-only, fresh context; its verdict is the review record |

**Exception:** Do not delegate tasks completable in 1-2 tool calls (reading a file, small inline edit).
