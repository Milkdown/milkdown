import { editorStateCtx, editorViewCtx, parserCtx } from '@milkdown/core'
import { EditorState } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { withEditor } from './test-utils'

describe('getMarkdown with a view', () => {
  it('reads the state of the view', async () => {
    await withEditor('Before\n', (editor) => {
      editor.action((ctx) => {
        const view = ctx.get(editorViewCtx)
        // `updateState` skips the transaction that keeps editorStateCtx
        // current, so only the view has the new document.
        view.updateState(
          EditorState.create({
            doc: ctx.get(parserCtx)('After\n'),
            plugins: view.state.plugins,
          })
        )
        expect(ctx.get(editorStateCtx).doc.textContent).toBe('Before')
      })

      expect(editor.action(getMarkdown())).toBe('After\n')
    })
  })
})
