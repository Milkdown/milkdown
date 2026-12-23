import { defaultValueCtx, Editor, rootCtx } from '@milkdown/core'
import { clipboard } from '@milkdown/plugin-clipboard'
import { frontmatter } from '@milkdown/plugin-frontmatter'
import { history } from '@milkdown/plugin-history'
import { commonmark } from '@milkdown/preset-commonmark'
import { nord } from '@milkdown/theme-nord'

import { setup } from '../utils'
import '@milkdown/theme-nord/style.css'

import '../style.css'

// The frontmatter plugin changes the doc node of the preset, so it comes
// after `commonmark`. A test can set the first document with
// `__defaultMarkdown__` in an init script, so that the editor starts with
// it and with its own first selection.
setup(() => {
  return Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.getElementById('app'))
      ctx.set(defaultValueCtx, globalThis.__defaultMarkdown__ ?? '')
    })
    .config(nord)
    .use(commonmark)
    .use(frontmatter)
    .use(history)
    .use(clipboard)
    .create()
}).catch(console.error)
