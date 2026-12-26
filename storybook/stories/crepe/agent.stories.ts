import type { Meta, StoryObj } from '@storybook/html'

import crepe from '@milkdown/crepe/theme/classic.css?inline'
import frame from '@milkdown/crepe/theme/frame.css?inline'
import { basicLight } from '@uiw/codemirror-theme-basic'

import type { AgentArgs } from './agent/setup'

import { setupAgent } from './agent/setup'

const meta: Meta<AgentArgs> = {
  title: 'Crepe/Agent',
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
    setupAgent({ args, style: crepe, theme: basicLight, dark: false }),
  args: { ...defaultArgs },
}

export const Frame: Story = {
  render: (args) =>
    setupAgent({ args, style: frame, theme: basicLight, dark: false }),
  args: { ...defaultArgs },
}
