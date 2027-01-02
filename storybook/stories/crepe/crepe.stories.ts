import type { Meta, StoryObj } from '@storybook/html'

import crepe from '@milkdown/crepe/theme/classic.css?inline'
import { basicLight } from '@uiw/codemirror-theme-basic'

import type { Args } from './setup'

import {
  frontmatterContent,
  hideAIArgs,
  longContent,
  setup,
  setupAIDemo,
  wikiContent,
} from './setup'

const meta: Meta = {
  title: 'Crepe/Crepe',
  argTypes: {
    language: {
      options: ['EN', 'JA'],
      control: { type: 'radio' },
    },
    aiProvider: {
      options: ['openai', 'anthropic'],
      control: { type: 'radio' },
    },
    aiModel: {
      control: { type: 'text' },
      description:
        'Override the model id. When empty, defaults to gpt-4o-mini (openai) or claude-sonnet-4-5 (anthropic).',
    },
  },
}

export default meta

type Story = StoryObj<Args>

const defaultArgs: Args = {
  readonly: false,
  defaultValue: '',
  enableCodemirror: true,
  enableTopBar: false,
  enableAI: false,
  language: 'EN',
  aiProvider: 'openai',
  aiModel: '',
}

export const Empty: Story = {
  render: (args) => {
    return setup({
      args,
      style: crepe,
      theme: basicLight,
    })
  },
  args: {
    ...defaultArgs,
  },
  argTypes: hideAIArgs,
}

export const WithDefaultValue: Story = {
  ...Empty,
  args: {
    ...defaultArgs,
    defaultValue: longContent,
  },
}

export const Frontmatter: Story = {
  ...Empty,
  args: {
    ...defaultArgs,
    defaultValue: frontmatterContent,
  },
}

export const WikiValue: Story = {
  ...Empty,
  args: {
    ...defaultArgs,
    defaultValue: wikiContent,
  },
}

/// Select text and use the comment button of the toolbar. A click on
/// a marked range opens its thread.
export const Comments: Story = {
  ...Empty,
  args: {
    ...defaultArgs,
    enableComments: true,
    defaultValue: wikiContent,
  },
}

export const AIDemo: Story = {
  render: (args) => {
    return setupAIDemo({ args, style: crepe, theme: basicLight })
  },
  args: {
    ...defaultArgs,
    defaultValue: longContent,
    enableAI: true,
  },
}
