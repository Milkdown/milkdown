import { editorViewCtx } from '@milkdown/kit/core'
import { Slice } from '@milkdown/kit/prose/model'
import { TextSelection } from '@milkdown/kit/prose/state'
import { beforeAll, describe, expect, test, vi } from 'vitest'

import type { CrepeConfig } from '../../core'
import type { EmojiFeatureConfig } from './index'

import { createCrepe } from '../../__test__/create-crepe'
import { CrepeFeature } from '../index'

// jsdom has none, and a code block uses it.
beforeAll(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
})

async function setup(
  defaultValue: string,
  emoji?: EmojiFeatureConfig,
  config?: CrepeConfig
) {
  const crepe = createCrepe({
    defaultValue,
    features: { [CrepeFeature.Emoji]: true },
    featureConfigs: { [CrepeFeature.Emoji]: emoji },
    ...config,
  })
  await crepe.create()
  const view = crepe.editor.ctx.get(editorViewCtx)

  /// Type `text` at the end of the document, as a user does.
  const type = (text: string) => {
    view.dispatch(
      view.state.tr.setSelection(TextSelection.atEnd(view.state.doc))
    )
    for (const char of text) {
      const { from, to } = view.state.selection
      const insert = () => view.state.tr.insertText(char, from, to)
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, to, char, insert)
      )
      if (!handled) view.dispatch(insert())
    }
  }
  const paste = (text: string) => {
    const event = {
      clipboardData: {
        getData: (type: string) => (type === 'text/plain' ? text : ''),
      },
    } as unknown as ClipboardEvent
    view.someProp('handlePaste', (f) => f(view, event, Slice.empty, false))
  }
  return { crepe, view, type, paste }
}

describe('emoji feature', () => {
  test('is off by default', async () => {
    const { crepe, type } = await setup('a :smile:', undefined, {
      features: {},
    })
    type(' :heart:')
    expect(crepe.getMarkdown()).toBe('a :smile: :heart:\n')
  })

  test('replaces the shortcodes that are read, typed and pasted', async () => {
    const { crepe, type, paste } = await setup('a :smile:')
    expect(crepe.getMarkdown()).toBe('a 😄\n')

    type(' :+1:')
    expect(crepe.getMarkdown()).toBe('a 😄 👍\n')

    paste(':tada:')
    expect(crepe.getMarkdown()).toBe('a 😄 👍🎉\n')
  })

  test('replaces only a typed shortcode when `parse` is false', async () => {
    const { crepe, type, paste } = await setup('a:b:c', { parse: false })
    type(' :smile:')
    paste('x:x:x')
    expect(crepe.getMarkdown()).toBe('a:b:c 😄x:x:x\n')
  })

  test.each(['$a:b:c$', '$$\na:b:c\n$$', '`a:b:c`', '```\na:b:c\n```'])(
    'keeps %j',
    async (markdown) => {
      const { crepe } = await setup(markdown)
      expect(crepe.getMarkdown().trimEnd()).toBe(markdown)
    }
  )

  test('keeps the source of a block that did not change', async () => {
    const { crepe, type } = await setup('a :smile:\n\nb', undefined, {
      features: { [CrepeFeature.Emoji]: true },
      preserveSource: true,
    })
    type(' :+1:')
    expect(crepe.getMarkdown().trimEnd()).toBe('a :smile:\n\nb 👍')
  })

  test('shows in the description of the editor', async () => {
    const { crepe } = await setup('')
    expect(crepe.editor.describe().plugins).toContainEqual(
      expect.objectContaining({ kind: 'Remark', target: 'remarkEmoji' })
    )
  })
})
