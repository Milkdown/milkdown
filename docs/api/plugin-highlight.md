# @milkdown/plugin-highlight

Highlight plugin for [milkdown](https://milkdown.dev).
Built on top of [prosemirror-highlight](https://github.com/ocavue/prosemirror-highlight).

Supports:

- [Shiki](https://github.com/shikijs/shiki)
- [Lowlight](https://github.com/robertknight/lowlight.js) (based on [Highlight.js](https://github.com/highlightjs/highlight.js))
- [Refractor](https://github.com/wooorm/refractor) (based on [Prism.js](https://github.com/PrismJS/prism))
- [Sugar high](https://github.com/huozhi/sugar-high)
- [Lezer](https://lezer.codemirror.net/)
- [@pierre/highlights](https://www.npmjs.com/package/@pierre/highlights)

@highlight
@highlightPluginConfig
@highlightPlugin

## Usage

```typescript
import { createParser } from '@milkdown/plugin-highlight/shiki'
// For shiki
import { getSingletonHighlighter } from 'shiki'
const highlighter = await getSingletonHighlighter({
  themes: ['github-light'],
  langs: ['javascript', 'typescript', 'python'],
})
const parser = createParser(highlighter)

// For lowlight
import 'highlight.js/styles/default.css'
import { createParser } from '@milkdown/plugin-highlight/lowlight'
import { common, createLowlight } from 'lowlight'
const lowlight = createLowlight(common)
const parser = createParser(lowlight)

import { createParser } from '@milkdown/plugin-highlight/refractor'
// For refractor
import { refractor } from 'refractor/all'
const parser = createParser(refractor)

// For sugar high
import { createParser } from '@milkdown/plugin-highlight/sugar-high'
const parser = createParser()

// For lezer
import { classHighlighter } from '@lezer/highlight'
import { parser as javascriptParser } from '@lezer/javascript'
import { createParser } from '@milkdown/plugin-highlight/lezer'
const parser = createParser({
  highlighter: classHighlighter,
  // Return `undefined` for a language that has no parser.
  parse: ({ content, language }) =>
    language === 'javascript' ? javascriptParser.parse(content) : undefined,
})

// For @pierre/highlights
import { createParser } from '@milkdown/plugin-highlight/pierre-highlights'
import { createHighlighter } from '@pierre/highlights/core'
import typescript from '@pierre/highlights/langs/typescript'
import pierreLight from '@pierre/highlights/themes/pierre-light'
const highlighter = await createHighlighter({
  themes: [pierreLight],
  langs: [typescript],
})
const parser = createParser(highlighter, { theme: 'pierre-light' })

// Setup
import { highlight, highlightPluginConfig } from '@milkdown/plugin-highlight'
Editor.make()
  .config((ctx) => {
    ctx.set(highlightPluginConfig.key, { parser })
  })
  .use(highlight)
  .create()
```

## Migrate from plugin-prism

Milkdown 8.0 removes `@milkdown/plugin-prism`.
Use this plugin with the refractor parser as an alternative.

Install the packages:

```bash
npm install @milkdown/plugin-highlight refractor
```

Then replace `prism` with `highlight`:

```typescript
import { highlight, highlightPluginConfig } from '@milkdown/plugin-highlight'
import { createParser } from '@milkdown/plugin-highlight/refractor'
import { refractor } from 'refractor'

const parse = createParser(refractor)

Editor.make()
  .config((ctx) => {
    ctx.set(highlightPluginConfig.key, {
      // Refractor throws an error if it does not know the language.
      parser: (options) =>
        options.language && refractor.registered(options.language)
          ? parse(options)
          : [],
    })
  })
  .use(commonmark)
  .use(highlight)
  .create()
```

If you used `configureRefractor` of `prismConfig`, register the languages on `refractor` before you create the editor.

The class names are the same, so you can keep your prism theme.
But the refractor parser adds a class only for the outermost token.
For example, an HTML tag gets one `token tag` class, and its attributes do not get their own classes.
If you need full detail for nested tokens, use the shiki parser.
Shiki has its own themes and does not use the prism classes.
