import {
  defaultHighlightStyle,
  HighlightStyle,
  highlightingFor,
  syntaxHighlighting,
} from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { describe, expect, onTestFinished, test, vi } from 'vitest'

import { createMermaidLanguage } from './language'

async function createView(doc: string) {
  const support = await createMermaidLanguage().load()
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [support, syntaxHighlighting(defaultHighlightStyle)],
    }),
    parent: document.body,
  })
  onTestFinished(() => view.destroy())
  return view
}

// The innermost class on the text, as the color of the text comes from it.
function classOf(view: EditorView, text: string) {
  const span = Array.from(view.contentDOM.querySelectorAll('span')).find(
    (span) => span.textContent === text && !span.querySelector('span')
  )
  return span?.className
}

const stringClass = (view: EditorView) =>
  highlightingFor(view.state, [tags.string])

describe('semantic highlight of mermaid', () => {
  test('marks the label of a node as a string', async () => {
    const view = await createView('flowchart LR\n  A[Write markdown] --> B')

    // The stream parser reads the label as two words. The language
    // service knows that it is the text of the label.
    await vi.waitFor(() =>
      expect(classOf(view, 'Write markdown')).toBe(stringClass(view))
    )
  })

  test('follows a change of the text', async () => {
    const view = await createView('flowchart LR\n  A[First label] --> B')
    // The service is loaded before the edit, so the edit goes through the
    // update of the loaded plugin.
    await vi.waitFor(() =>
      expect(classOf(view, 'First label')).toBe(stringClass(view))
    )

    view.dispatch({
      changes: { from: view.state.doc.length, insert: '[Last label]' },
    })

    await vi.waitFor(() =>
      expect(classOf(view, 'Last label')).toBe(stringClass(view))
    )
  })

  test('loads the support of another type of diagram', async () => {
    const view = await createView('classDiagram\n  Animal <|-- Duck')
    const classNameClass = highlightingFor(view.state, [tags.className])

    await vi.waitFor(() => expect(classOf(view, 'Duck')).toBe(classNameClass))
  })

  test('follows a theme that styles only some tags', async () => {
    const theme = new Compartment()
    const red = HighlightStyle.define([{ tag: tags.string, color: 'red' }])
    const blue = HighlightStyle.define([{ tag: tags.string, color: 'blue' }])
    const support = await createMermaidLanguage().load()
    const view = new EditorView({
      state: EditorState.create({
        doc: 'flowchart LR\n  A[Write markdown] --> B',
        extensions: [support, theme.of(syntaxHighlighting(red))],
      }),
      parent: document.body,
    })
    onTestFinished(() => view.destroy())
    await vi.waitFor(() =>
      expect(classOf(view, 'Write markdown')).toBe(stringClass(view))
    )

    view.dispatch({ effects: theme.reconfigure(syntaxHighlighting(blue)) })

    expect(classOf(view, 'Write markdown')).toBe(stringClass(view))
  })
})
