import { Plugin } from '@milkdown/prose/state'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import { Doc } from 'yjs'

import { createEditor, serviceOf, viewOf } from './test-utils'

// `y-prosemirror` sends an awareness change to the editor in a timer.

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

async function connect() {
  const doc = new Doc()
  const awareness = new Awareness(doc)
  const editor = await createEditor('')
  serviceOf(editor)
    .bindDoc(doc)
    .setAwareness(awareness)
    .applyTemplate('Hello')
    .connect()
  vi.runOnlyPendingTimers()
  return { doc, awareness, editor }
}

it.each(['before', 'after'])(
  'throws no error when the awareness goes %s the editor',
  async (order) => {
    const { doc, awareness, editor } = await connect()
    const { state } = viewOf(editor)
    const view = viewOf(editor)
    awareness.setLocalStateField('user', { name: 'A' })
    if (order === 'before') awareness.destroy()
    await editor.destroy()
    if (order === 'after') awareness.destroy()
    expect(() => vi.runOnlyPendingTimers()).not.toThrow()
    expect(view.state).toBe(state)
    doc.destroy()
  }
)

it('still sends an awareness change to the editor after a reconnect', async () => {
  const { doc, awareness, editor } = await connect()
  const next = new Awareness(doc)
  serviceOf(editor).setAwareness(next)
  awareness.destroy()
  vi.runOnlyPendingTimers()

  const { state } = viewOf(editor)
  next.setLocalStateField('user', { name: 'A' })
  vi.runOnlyPendingTimers()
  expect(viewOf(editor).state).not.toBe(state)
  await editor.destroy()
  next.destroy()
  doc.destroy()
})

it('still sends an awareness change to the editor after another plugin changes', async () => {
  const { doc, awareness, editor } = await connect()
  const view = viewOf(editor)
  const { plugins } = view.state
  view.updateState(
    view.state.reconfigure({ plugins: [...plugins, new Plugin({})] })
  )
  vi.runOnlyPendingTimers()

  const { state } = view
  awareness.setLocalStateField('user', { name: 'A' })
  vi.runOnlyPendingTimers()
  expect(view.state).not.toBe(state)
  await editor.destroy()
  awareness.destroy()
  doc.destroy()
})
