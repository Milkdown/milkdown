import type { MdxComponentSpec } from '@milkdown/plugin-mdx'

import { Editor, rootCtx } from '@milkdown/core'
import { history } from '@milkdown/plugin-history'
import { mdx, mdxComponentsConfig } from '@milkdown/plugin-mdx'
import { commonmark } from '@milkdown/preset-commonmark'
import { nord } from '@milkdown/theme-nord'

import { setup } from '../utils'
import '@milkdown/theme-nord/style.css'

import '../style.css'

const Callout: MdxComponentSpec = {
  content: 'block',
  props: {
    type: { type: 'enum', options: ['info', 'warning'], default: 'info' },
  },
  render: ({ props }) => {
    const dom = document.createElement('div')
    dom.className = 'callout'
    const contentDOM = document.createElement('div')
    contentDOM.className = 'callout-content'
    dom.append(contentDOM)

    const update = (next: typeof props) => {
      dom.dataset.variant = typeof next.type === 'string' ? next.type : 'info'
    }
    update(props)
    return { dom, contentDOM, update }
  },
}

const Kbd: MdxComponentSpec = {
  content: 'inline',
  render: () => {
    const dom = document.createElement('kbd')
    return { dom, contentDOM: dom }
  },
}

setup(() => {
  return Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.getElementById('app'))
      ctx.update(mdxComponentsConfig.key, (prev) => ({
        ...prev,
        components: { ...prev.components, Callout, Kbd },
      }))
    })
    .config(nord)
    .use(commonmark)
    .use(history)
    .use(mdx)
    .create()
}).catch(console.error)
