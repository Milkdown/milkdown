import type { MdxFeatureConfig } from '@milkdown/crepe/feature/mdx'
import type { Meta, StoryObj } from '@storybook/html'

import crepeDark from '@milkdown/crepe/theme/classic-dark.css?inline'
import crepe from '@milkdown/crepe/theme/classic.css?inline'
import { basicDark, basicLight } from '@uiw/codemirror-theme-basic'

import type { Args } from './setup'

import { components } from './mdx-components'
import componentStyle from './mdx-components.css?inline'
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

const mdxConfig: MdxFeatureConfig = { components }

const mdxContent = `import { Chart } from './chart'

export const meta = { title: 'MDX in Crepe' }

# MDX in Crepe

Type \`/\` in an empty line to insert one of the components.

<Callout type="success">
  A callout has **markdown** in it. Its \`type\` is \`info\`, \`success\` or
  \`warning\`.
</Callout>

Click a component to see its props. The button next to its name opens a
form for them. The chart is drawn from the numbers in \`data\`:

<Chart kind="area" title="Visitors per day" data={[12, 19, 8, 24, 16, 28, 21]} />

A component can have a prop of each type:

<Post name="Ada Lovelace" handle="ada" verified likes={1843} text="The Analytical Engine weaves algebraic patterns, just as the Jacquard loom weaves flowers and leaves." onLike={() => like('ada')} />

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
    return setup({
      args,
      style: crepe + componentStyle,
      theme: basicLight,
      mdxConfig,
    })
  },
  args: defaultArgs,
}

export const Dark: Story = {
  render: (args) => {
    return setup({
      args,
      style: crepeDark + componentStyle,
      theme: basicDark,
      mdxConfig,
    })
  },
  args: defaultArgs,
}
