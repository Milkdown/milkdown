import type { Meta, StoryObj } from '@storybook/html'

import { frontmatter } from '@milkdown/kit/plugin/frontmatter'

import type { CommonArgs } from '../utils/shadow'

import { setupMilkdown } from '../utils/shadow'
import style from './frontmatter.css?inline'

const meta: Meta<CommonArgs> = {
  title: 'Plugins/Frontmatter',
}

export default meta

type Story = StoryObj<CommonArgs>

const defaultValue = `---
title: Hello Milkdown
tags: [editor, markdown]
draft: false
---

# Frontmatter

The block above is the frontmatter of the document. The editor keeps its text as it is.

To make a new frontmatter, select all and delete. Then type \`---\` at the start of the empty document.
`

export const Default: Story = {
  render: (args) =>
    setupMilkdown([style], args, (editor) => {
      editor.use(frontmatter)
    }),
  args: {
    readonly: false,
    defaultValue,
  },
}
