import type { MdxComponentSpec } from '@milkdown/kit/plugin/mdx'
import type { Meta, StoryObj } from '@storybook/html'

import { mdx, mdxComponentsConfig } from '@milkdown/kit/plugin/mdx'

import type { CommonArgs } from '../utils/shadow'

import { setupMilkdown } from '../utils/shadow'
import style from './mdx.css?inline'

const meta: Meta<CommonArgs> = {
  title: 'Plugins/Mdx',
}

export default meta

type Story = StoryObj<CommonArgs>

const defaultValue = `import { Chart } from './chart'

# MDX

Press <Kbd>Ctrl</Kbd> and see {props.count} items. An <Unknown a="1">inline component</Unknown> keeps its content.

<Callout type="warning" title="Careful">
  The content of a component is **markdown**.

  - It can hold lists
  - and any other block
</Callout>

<Chart data={[1, 2, 3]} {...rest} />

{props.children}

This paragraph has a <br> tag, which is not valid MDX.
`

const Callout: MdxComponentSpec = {
  content: 'block',
  props: {
    type: { type: 'enum', options: ['info', 'warning'], default: 'info' },
    title: { type: 'string' },
  },
  render: ({ props }) => {
    const dom = document.createElement('div')
    dom.className = 'callout'
    const title = document.createElement('div')
    title.className = 'callout-title'
    title.contentEditable = 'false'
    const contentDOM = document.createElement('div')
    dom.append(title, contentDOM)

    const update = (next: typeof props) => {
      const { type, title: text } = next
      dom.dataset.variant = typeof type === 'string' ? type : 'info'
      title.textContent = typeof text === 'string' ? text : ''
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

export const Default: Story = {
  render: (args) =>
    setupMilkdown([style], args, (editor) => {
      editor
        .config((ctx) => {
          ctx.update(mdxComponentsConfig.key, (prev) => ({
            ...prev,
            components: { ...prev.components, Callout, Kbd },
          }))
        })
        .use(mdx)
    }),
  args: {
    readonly: false,
    defaultValue,
  },
}
