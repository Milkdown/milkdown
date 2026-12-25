import type { Meta, StoryObj } from '@storybook/html'

import crepeDark from '@milkdown/crepe/theme/classic-dark.css?inline'
import frameDark from '@milkdown/crepe/theme/frame-dark.css?inline'
import { basicDark } from '@uiw/codemirror-theme-basic'

import type { AgentArgs } from './agent/setup'

import { setupAgent } from './agent/setup'

const meta: Meta<AgentArgs> = {
  title: 'Crepe/Agent Dark',
  argTypes: {
    delay: {
      control: { type: 'number', min: 0, step: 100 },
      description: 'The time in milliseconds before each step of the script.',
    },
  },
}

export default meta

type Story = StoryObj<AgentArgs>

const defaultArgs: AgentArgs = {
  readonly: false,
  delay: 800,
}

export const Classic: Story = {
  render: (args) =>
    setupAgent({ args, style: crepeDark, theme: basicDark, dark: true }),
  args: { ...defaultArgs },
}

export const Frame: Story = {
  render: (args) =>
    setupAgent({ args, style: frameDark, theme: basicDark, dark: true }),
  args: { ...defaultArgs },
}
