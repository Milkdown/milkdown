import type { MdxFeatureConfig } from '@milkdown/crepe/feature/mdx'
import type { Meta, StoryObj } from '@storybook/html'

import crepeDark from '@milkdown/crepe/theme/classic-dark.css?inline'
import crepe from '@milkdown/crepe/theme/classic.css?inline'
import { basicDark, basicLight } from '@uiw/codemirror-theme-basic'

import type { Args } from './setup'

import { hideAIArgs, setup } from './setup'

const meta: Meta = {
  title: 'Crepe/MDX',
  argTypes: {
    ...hideAIArgs,
    language: { table: { disable: true } },
  },
}

export default meta

type Story = StoryObj<Args>

const mdxConfig: MdxFeatureConfig = {
  components: {
    Callout: {
      content: 'block',
      label: 'Callout',
      description: 'A box that stands out from the text.',
      props: {
        type: { type: 'enum', options: ['info', 'warning'], default: 'info' },
      },
      render: ({ props }) => {
        const dom = document.createElement('div')
        dom.style.margin = '8px 0'
        dom.style.padding = '4px 16px'
        dom.style.borderRadius = '4px'
        dom.style.background = 'var(--crepe-color-surface-low)'
        const contentDOM = document.createElement('div')
        dom.append(contentDOM)
        const update = (next: typeof props) => {
          const warning = next.type === 'warning'
          dom.style.borderLeft = `4px solid ${
            warning ? 'var(--crepe-color-error)' : 'var(--crepe-color-primary)'
          }`
        }
        update(props)
        return { dom, contentDOM, update }
      },
    },
    Chart: {
      content: 'none',
      props: {
        kind: { type: 'enum', options: ['bar', 'line'], default: 'bar' },
      },
      render: ({ props }) => {
        const dom = document.createElement('div')
        dom.style.margin = '8px 0'
        dom.style.padding = '16px'
        dom.style.borderRadius = '4px'
        dom.style.background = 'var(--crepe-color-surface)'
        dom.style.color = 'var(--crepe-color-on-surface-variant)'
        dom.style.fontFamily = 'var(--crepe-font-code)'
        const update = (next: typeof props) => {
          const kind = typeof next.kind === 'string' ? next.kind : 'bar'
          dom.textContent = `Chart: ${kind}`
        }
        update(props)
        return { dom, update }
      },
    },
    // A component with a prop of each type. Its view has no `update`, so
    // the editor makes it again when a prop changes.
    Profile: {
      content: 'none',
      label: 'Profile',
      description: 'A card with a prop of each type.',
      props: {
        name: { type: 'string', label: 'Name', default: 'Anonymous' },
        age: { type: 'number', label: 'Age' },
        verified: { type: 'boolean', label: 'Verified' },
        size: {
          type: 'enum',
          label: 'Size',
          options: ['small', 'medium', 'large'],
          default: 'medium',
        },
        onFollow: { type: 'expression', label: 'On follow' },
      },
      render: ({ props }) => {
        const dom = document.createElement('div')
        dom.style.margin = '8px 0'
        dom.style.padding = '12px 16px'
        dom.style.borderRadius = '4px'
        dom.style.background = 'var(--crepe-color-surface)'
        dom.style.color = 'var(--crepe-color-on-surface)'
        const name = typeof props.name === 'string' ? props.name : 'Anonymous'
        const age =
          typeof props.age === 'object' ? `, ${props.age.expression}` : ''
        const verified = props.verified === true ? ' ✓' : ''
        const size = typeof props.size === 'string' ? props.size : 'medium'
        dom.textContent = `${name}${age}${verified} (${size})`
        return { dom }
      },
    },
    Kbd: {
      content: 'inline',
      label: 'Keyboard key',
      render: () => {
        const dom = document.createElement('kbd')
        dom.style.padding = '0 4px'
        dom.style.border = '1px solid var(--crepe-color-outline)'
        dom.style.borderRadius = '4px'
        dom.style.fontFamily = 'var(--crepe-font-code)'
        dom.style.fontSize = '87.5%'
        return { dom, contentDOM: dom }
      },
    },
  },
}

const mdxContent = `import { Chart } from './chart'

export const meta = { title: 'MDX in Crepe' }

# MDX in Crepe

Type \`/\` in an empty line to insert one of the components.

<Callout type="warning">
  A callout has **markdown** in it.
</Callout>

<Chart kind="line" />

Click a component to see its props. The button next to its name opens a
form for them.

<Profile name="Ada" age={36} verified size="large" onFollow={() => follow('ada')} />

Press <Kbd>Ctrl</Kbd> and <Kbd>K</Kbd>. One plus one is {1 + 1}.

Click an expression in a line, such as {props.name} or <Kbd>{props.key}</Kbd>,
to edit it in a tooltip. Enter writes it, and Escape closes the tooltip.

<Unknown title="Not in the config" />

The \`import\` and \`export\` statements at the top, the expression below and
the line that is not valid MDX are edited in CodeMirror. Fix the line, then
move the cursor out of it, and it becomes MDX again.

{props.footer}

This line is not valid MDX: a { b
`

const defaultArgs: Args = {
  readonly: false,
  defaultValue: mdxContent,
  enableCodemirror: true,
  enableTopBar: false,
  enableAI: false,
  language: 'EN',
  aiProvider: 'openai',
  aiModel: '',
}

export const Light: Story = {
  render: (args) => {
    return setup({ args, style: crepe, theme: basicLight, mdxConfig })
  },
  args: defaultArgs,
}

export const Dark: Story = {
  render: (args) => {
    return setup({ args, style: crepeDark, theme: basicDark, mdxConfig })
  },
  args: defaultArgs,
}
