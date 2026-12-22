import { commandsCtx, editorViewCtx } from '@milkdown/core'
import { DOMParser, DOMSerializer } from '@milkdown/prose/model'
import { describe, expect, it } from 'vitest'

import { commonmark } from '..'
import { updateCodeBlockLanguageCommand } from '../node/code-block'
import { roundTrip, withEditor } from './test-utils'

// The info string of a fence has the language and then, after a space, the
// meta. remark keeps them apart as `lang` and `meta`.
describe('the meta of a fenced code block', () => {
  it('round-trips', async () => {
    const markdown = '```js title="a.js" {1,3}\nconst a = 1\n```\n'
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('is an attribute next to the language', async () => {
    await withEditor('```js title="a.js"\nx\n```\n', (editor) =>
      editor.action((ctx) => {
        const block = ctx.get(editorViewCtx).state.doc.firstChild!
        expect(block.type.name).toBe('code_block')
        expect(block.attrs.language).toBe('js')
        expect(block.attrs.meta).toBe('title="a.js"')
      })
    )
  })

  it('is null when the fence has only a language', async () => {
    await withEditor('```js\nx\n```\n', (editor) =>
      editor.action((ctx) => {
        const doc = ctx.get(editorViewCtx).state.doc
        expect(() => doc.check()).not.toThrow()
        expect(doc.firstChild!.attrs.meta).toBeNull()
      })
    )
    expect(await roundTrip('```js\nx\n```\n')).toBe('```js\nx\n```\n')
    expect(await roundTrip('```\nx\n```\n')).toBe('```\nx\n```\n')
  })

  it('goes through the DOM, as in a copy and paste', async () => {
    await withEditor('```js title="a.js"\nx\n```\n', (editor) =>
      editor.action((ctx) => {
        const { doc, schema } = ctx.get(editorViewCtx).state
        const dom = DOMSerializer.fromSchema(schema).serializeFragment(
          doc.content
        )
        const pre = dom.firstChild as HTMLElement
        expect(pre.dataset.meta).toBe('title="a.js"')

        const parsed = DOMParser.fromSchema(schema).parseSlice(dom)
        expect(parsed.content.firstChild!.attrs.meta).toBe('title="a.js"')
      })
    )
  })

  it('is not written for a block made without one', async () => {
    await withEditor('', (editor) =>
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        const { schema } = view.state
        const block = schema.nodes.code_block!.create(
          { language: 'py' },
          schema.text('x')
        )
        view.dispatch(
          view.state.tr.replaceWith(0, view.state.doc.content.size, block)
        )
        const pre = view.dom.querySelector('pre')!
        expect(pre.hasAttribute('data-meta')).toBe(false)
      })
    )
  })

  // Markdown has no place for a meta without a language: the serializer
  // writes the meta only after a language.
  describe('without a language', () => {
    it('is not read from the DOM', async () => {
      await withEditor('', (editor) =>
        editor.action((ctx) => {
          const { schema } = ctx.get(editorViewCtx).state
          const dom = document.createElement('div')
          dom.innerHTML = '<pre data-meta="title=a.js"><code>x</code></pre>'
          const parsed = DOMParser.fromSchema(schema).parse(dom)
          const block = parsed.firstChild!
          expect(block.type.name).toBe('code_block')
          expect(block.attrs.meta).toBeNull()
        })
      )
    })

    it('is cleared with the language by the command', async () => {
      await withEditor(
        '```js title="a.js"\nx\n```\n',
        (editor) =>
          editor.action((ctx) => {
            const commands = ctx.get(commandsCtx)
            const view = ctx.get(editorViewCtx)
            commands.call(updateCodeBlockLanguageCommand.key, {
              pos: 0,
              language: 'ts',
            })
            expect(view.state.doc.firstChild!.attrs.meta).toBe('title="a.js"')
            commands.call(updateCodeBlockLanguageCommand.key, {
              pos: 0,
              language: '',
            })
            expect(view.state.doc.firstChild!.attrs.meta).toBeNull()
          }),
        // The preset does not register this command.
        commonmark,
        updateCodeBlockLanguageCommand
      )
    })
  })
})
