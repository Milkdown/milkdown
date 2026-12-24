import type { Editor } from '@milkdown/core'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc } from 'yjs'

import { TextSelection } from '@milkdown/prose/state'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  onTestFinished,
} from 'vitest'
import {
  prosemirrorToYDoc,
  redo,
  undo,
  yCursorPluginKey,
  ySyncPluginKey,
  yUndoPluginKey,
  yXmlFragmentToProseMirrorRootNode,
} from 'y-prosemirror'
import {
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
} from 'y-protocols/awareness'
import {
  Doc as YDoc,
  UndoManager,
  createAbsolutePositionFromRelativePosition,
  createRelativePositionFromJSON,
  createRelativePositionFromTypeIndex,
} from 'yjs'

import type { CollabServiceOptions } from '../collab-service'

import {
  createAwareness,
  createEditor,
  serviceOf,
  syncDocs,
  textOf,
  viewOf,
} from './test-utils'

/// Make a doc whose fragment holds one paragraph with `text`.
function docWithText(editor: Editor, text: string) {
  const { schema } = viewOf(editor).state
  const node = schema.node('doc', null, [
    schema.node('paragraph', null, [schema.text(text)]),
  ])
  return prosemirrorToYDoc(node, 'prosemirror')
}

/// The text content of the fragment of `doc`.
function fragmentText(editor: Editor, doc: Doc) {
  const { schema } = viewOf(editor).state
  return yXmlFragmentToProseMirrorRootNode(
    doc.getXmlFragment('prosemirror'),
    schema
  ).textContent
}

function typeAtEnd(editor: Editor, text: string) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText(text, view.state.doc.content.size - 1))
}

/// The count of observers that a sync binding adds to `doc`.
/// A binding adds one deep observer on the fragment and
/// one `afterAllTransactions` listener on the doc.
function bindingObservers(doc: Doc) {
  const fragment = doc.getXmlFragment('prosemirror') as unknown as {
    _dEH: { l: unknown[] }
  }
  const observers = (
    doc as unknown as { _observers: Map<string, Set<unknown>> }
  )._observers
  return {
    deep: fragment._dEH.l.length,
    afterAll: observers.get('afterAllTransactions')?.size ?? 0,
  }
}

/// The binding of the running ySync plugin.
/// Each reconnect makes a new one, so it tells if a reconnect occurred.
const bindingOf = (editor: Editor) =>
  ySyncPluginKey.getState(viewOf(editor).state)?.binding

/// The undo manager of the running yUndo plugin.
const undoManagerOf = (editor: Editor) =>
  yUndoPluginKey.getState(viewOf(editor).state)?.undoManager

/// Wait for the deferred work of y-prosemirror.
/// The cursor plugin sends an awareness update in a `setTimeout`.
/// If the editor is destroyed before it runs, the dispatch fails.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/// A `getSelection` option that records each call.
/// The cursor plugin calls it when it writes the cursor.
/// Do not use `yCursorStateField` for this check: in y-prosemirror 1.3.7
/// a field name other than `cursor` makes the cursor plugin write the
/// field again on each update, so the view dispatches without end.
const spyGetSelection = () =>
  vi.fn((state: { selection: unknown }) => state.selection)

/// Check that the local cursor in `awareness` resolves in the fragment of `doc`.
/// A cursor that the plugin computes against another fragment does not resolve.
function expectCursorIn(awareness: Awareness, doc: Doc) {
  const cursor = awareness.getLocalState()?.cursor
  expect(cursor).toBeTruthy()
  const anchor = createAbsolutePositionFromRelativePosition(
    createRelativePositionFromJSON(cursor.anchor),
    doc
  )
  expect(anchor).not.toBeNull()

  // The selection is in the text, so the anchor must be in a text node.
  // A cursor that is computed against an old fragment falls back to a
  // position on the root type. Such a position resolves in all docs.
  const fragment = doc.getXmlFragment('prosemirror')
  expect(anchor?.type).not.toBe(fragment)

  // Go up from the text node to its root type.
  type Parent = { _item: { parent: Parent } | null }
  let root = anchor?.type as unknown as Parent | undefined
  while (root?._item) root = root._item.parent
  expect(root).toBe(fragment)
}

/// A user undo manager that tracks the edits of the sync plugin.
const userUndoManager = (doc: Doc) =>
  new UndoManager(doc.getXmlFragment('prosemirror'), {
    trackedOrigins: new Set([ySyncPluginKey]),
  })

/// Focus the editor and move the selection to the start of the text.
/// The cursor plugin writes the cursor only when the view has focus.
function focusAndSelect(editor: Editor) {
  const view = viewOf(editor)
  view.focus()
  expect(view.hasFocus()).toBe(true)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
  )
}

describe('change the service while it is connected', () => {
  let editor: Editor

  beforeEach(async () => {
    editor = await createEditor()
  })

  afterEach(async () => {
    await settle()
    await editor.destroy()
  })

  describe('bindDoc and bindXmlFragment', () => {
    it('binds the editor to the new doc at once', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      const service = serviceOf(editor).bindDoc(first).connect()
      expect(textOf(editor)).toBe('First')

      expect(service.bindDoc(second)).toBe(service)
      expect(textOf(editor)).toBe('Second')

      typeAtEnd(editor, '!')
      expect(fragmentText(editor, second)).toBe('Second!')
      expect(fragmentText(editor, first)).toBe('First')
    })

    it('puts the new doc in the sync plugin state', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      serviceOf(editor).bindDoc(first).connect().bindDoc(second)

      const syncState = ySyncPluginKey.getState(viewOf(editor).state)
      expect(syncState?.doc).toBe(second)
      expect(syncState?.type).toBe(second.getXmlFragment('prosemirror'))
      expect(syncState?.binding.doc).toBe(second)
    })

    it('undoes and redoes the edits in the new doc', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      serviceOf(editor).bindDoc(first).connect().bindDoc(second)

      typeAtEnd(editor, '!')
      expect(fragmentText(editor, second)).toBe('Second!')

      expect(undo(viewOf(editor).state)).toBe(true)
      expect(textOf(editor)).toBe('Second')
      expect(fragmentText(editor, second)).toBe('Second')

      expect(redo(viewOf(editor).state)).toBe(true)
      expect(textOf(editor)).toBe('Second!')
      expect(fragmentText(editor, second)).toBe('Second!')
      expect(fragmentText(editor, first)).toBe('First')
    })

    it('computes the local cursor against the new doc', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      const awareness = createAwareness(first)
      serviceOf(editor)
        .bindDoc(first)
        .setAwareness(awareness)
        .connect()
        .bindDoc(second)

      focusAndSelect(editor)
      expectCursorIn(awareness, second)
    })

    it('shows a remote cursor of the new doc', () => {
      const first = docWithText(editor, 'First')
      const local = docWithText(editor, 'Second')
      const remote = new YDoc()
      onTestFinished(syncDocs(local, remote))
      const localAwareness = createAwareness(local)
      const remoteAwareness = createAwareness(remote)
      serviceOf(editor)
        .bindDoc(first)
        .setAwareness(localAwareness)
        .connect()
        .bindDoc(local)

      // The remote peer puts its cursor in the text of the first paragraph.
      const paragraph = remote.getXmlFragment('prosemirror').get(0)
      const text = (paragraph as unknown as { get: (i: number) => never }).get(
        0
      )
      const position = createRelativePositionFromTypeIndex(text, 2)
      remoteAwareness.setLocalStateField('cursor', {
        anchor: position,
        head: position,
      })
      applyAwarenessUpdate(
        localAwareness,
        encodeAwarenessUpdate(remoteAwareness, [remote.clientID]),
        'remote'
      )

      // Do the update of the cursor plugin now, so that an error is thrown here.
      const view = viewOf(editor)
      expect(() =>
        view.dispatch(
          view.state.tr.setMeta(yCursorPluginKey, { awarenessUpdated: true })
        )
      ).not.toThrow()
      const decorations = yCursorPluginKey.getState(view.state)
      expect(decorations?.find().length).toBeGreaterThan(0)
    })

    it('does not show remote changes of the old doc after a rebind', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      serviceOf(editor).bindDoc(first).connect().bindDoc(second)

      first.getXmlFragment('prosemirror').delete(0, 1)
      expect(textOf(editor)).toBe('Second')
    })

    it('removes the observers of the old binding from the old doc', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      const service = serviceOf(editor).bindDoc(first).connect()
      expect(bindingObservers(first)).toEqual({ deep: 1, afterAll: 1 })

      service.bindDoc(second)
      expect(bindingObservers(first)).toEqual({ deep: 0, afterAll: 0 })
      expect(bindingObservers(second)).toEqual({ deep: 1, afterAll: 1 })
    })

    it('binds the editor to the new fragment at once', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      const service = serviceOf(editor).bindDoc(first).connect()

      expect(
        service.bindXmlFragment(second.getXmlFragment('prosemirror'))
      ).toBe(service)
      expect(textOf(editor)).toBe('Second')

      typeAtEnd(editor, '!')
      expect(fragmentText(editor, second)).toBe('Second!')
      expect(fragmentText(editor, first)).toBe('First')
    })

    it('does not reconnect when the fragment is the same', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      const binding = bindingOf(editor)
      expect(binding).toBeDefined()

      service.bindDoc(doc)
      service.bindXmlFragment(doc.getXmlFragment('prosemirror'))
      expect(bindingOf(editor)).toBe(binding)
    })
  })

  describe('setAwareness', () => {
    it('adds the cursor plugin at once', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      expect(yCursorPluginKey.getState(viewOf(editor).state)).toBeUndefined()

      const awareness = createAwareness(doc)
      expect(service.setAwareness(awareness)).toBe(service)
      expect(yCursorPluginKey.getState(viewOf(editor).state)).toBeDefined()
    })

    it('writes the cursor to the new awareness when the selection changes', () => {
      const doc = docWithText(editor, 'Hello')
      const awareness = createAwareness(doc)
      serviceOf(editor).bindDoc(doc).connect().setAwareness(awareness)
      expect(awareness.getLocalState()?.cursor).toBeUndefined()

      focusAndSelect(editor)
      expectCursorIn(awareness, doc)
    })

    it('does not use the old awareness after a change', () => {
      const doc = docWithText(editor, 'Hello')
      const first = createAwareness(doc)
      const second = createAwareness(doc)
      const service = serviceOf(editor).bindDoc(doc).setAwareness(first)
      service.connect()
      focusAndSelect(editor)
      expect(first.getLocalState()?.cursor).toBeTruthy()

      service.setAwareness(second)
      expect(first.getLocalState()?.cursor).toBeNull()

      focusAndSelect(editor)
      expectCursorIn(second, doc)
      expect(first.getLocalState()?.cursor).toBeNull()
    })

    it('does not reconnect when the awareness is the same', () => {
      const doc = docWithText(editor, 'Hello')
      const awareness = createAwareness(doc)
      const service = serviceOf(editor)
        .bindDoc(doc)
        .setAwareness(awareness)
        .connect()
      const binding = bindingOf(editor)
      expect(binding).toBeDefined()

      service.setAwareness(awareness)
      expect(bindingOf(editor)).toBe(binding)
    })
  })

  describe('setOptions and mergeOptions', () => {
    it('uses the new options of setOptions at once', () => {
      const doc = docWithText(editor, 'Hello')
      const awareness = createAwareness(doc)
      const service = serviceOf(editor)
        .bindDoc(doc)
        .setAwareness(awareness)
        .connect()

      const getSelection = spyGetSelection()
      expect(service.setOptions({ yCursorOpts: { getSelection } })).toBe(
        service
      )
      focusAndSelect(editor)
      expect(getSelection).toHaveBeenCalled()
      expectCursorIn(awareness, doc)
    })

    it('uses the new options of mergeOptions at once', () => {
      const doc = docWithText(editor, 'Hello')
      const awareness = createAwareness(doc)
      const service = serviceOf(editor)
        .bindDoc(doc)
        .setAwareness(awareness)
        .connect()

      const getSelection = spyGetSelection()
      expect(service.mergeOptions({ yCursorOpts: { getSelection } })).toBe(
        service
      )
      focusAndSelect(editor)
      expect(getSelection).toHaveBeenCalled()
      expectCursorIn(awareness, doc)
    })

    it('uses new yUndoOpts of setOptions at once', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      const before = undoManagerOf(editor)

      const undoManager = userUndoManager(doc)
      service.setOptions({ yUndoOpts: { undoManager } })
      expect(undoManagerOf(editor)).toBe(undoManager)
      expect(undoManagerOf(editor)).not.toBe(before)

      typeAtEnd(editor, '!')
      expect(undoManager.undoStack.length).toBe(1)
      expect(undo(viewOf(editor).state)).toBe(true)
      expect(textOf(editor)).toBe('Hello')
    })

    it('uses new yUndoOpts of mergeOptions at once', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()

      const undoManager = userUndoManager(doc)
      service.mergeOptions({ yUndoOpts: { undoManager } })
      expect(undoManagerOf(editor)).toBe(undoManager)

      typeAtEnd(editor, '!')
      expect(undoManager.undoStack.length).toBe(1)
      expect(undo(viewOf(editor).state)).toBe(true)
      expect(textOf(editor)).toBe('Hello')
    })

    it('makes a new, working undo manager only when yUndoOpts changes', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      const before = undoManagerOf(editor)

      service.mergeOptions({})
      expect(undoManagerOf(editor)).toBe(before)

      service.mergeOptions({ yUndoOpts: { protectedNodes: new Set() } })
      const after = undoManagerOf(editor)
      expect(after).not.toBe(before)

      typeAtEnd(editor, '!')
      expect(after?.undoStack.length).toBe(1)
      expect(undo(viewOf(editor).state)).toBe(true)
      expect(textOf(editor)).toBe('Hello')
    })

    it('keeps the editor bound to the doc after an options change', () => {
      const doc = docWithText(editor, 'Hello')
      serviceOf(editor).bindDoc(doc).connect().mergeOptions({})

      expect(textOf(editor)).toBe('Hello')
      typeAtEnd(editor, '!')
      expect(fragmentText(editor, doc)).toBe('Hello!')
      expect(bindingObservers(doc)).toEqual({ deep: 1, afterAll: 1 })
    })
  })

  describe('undo history on a reconnect', () => {
    /// Type `text` at the end as a new undo step.
    /// The undo manager merges edits in a short time into one step,
    /// so stop the capture first.
    function typeStep(text: string) {
      undoManagerOf(editor)?.stopCapturing()
      typeAtEnd(editor, text)
    }

    /// Make a change in the fragment of `doc` with the origin of the sync plugin.
    /// A live default undo manager of this fragment records it.
    function changeAsSyncPlugin(doc: Doc) {
      const fragment = doc.getXmlFragment('prosemirror')
      doc.transact(() => fragment.delete(0, 1), ySyncPluginKey)
    }

    const reconnects: [string, (doc: Doc) => void][] = [
      [
        'setAwareness',
        (doc) => serviceOf(editor).setAwareness(createAwareness(doc)),
      ],
      ['mergeOptions({})', () => serviceOf(editor).mergeOptions({})],
    ]

    it.each(reconnects)(
      'keeps the default undo manager and its history after %s',
      (_, reconnect) => {
        const doc = docWithText(editor, 'Hello')
        serviceOf(editor).bindDoc(doc).connect()
        const before = undoManagerOf(editor)
        typeStep(' world')

        reconnect(doc)
        expect(undoManagerOf(editor)).toBe(before)
        expect(before?.undoStack.length).toBe(1)

        typeStep('!')
        expect(before?.undoStack.length).toBe(2)

        const view = viewOf(editor)
        expect(undo(view.state)).toBe(true)
        expect(textOf(editor)).toBe('Hello world')
        expect(undo(view.state)).toBe(true)
        expect(textOf(editor)).toBe('Hello')
        expect(fragmentText(editor, doc)).toBe('Hello')

        expect(redo(view.state)).toBe(true)
        expect(textOf(editor)).toBe('Hello world')
        expect(redo(view.state)).toBe(true)
        expect(textOf(editor)).toBe('Hello world!')
        expect(fragmentText(editor, doc)).toBe('Hello world!')
      }
    )

    it('keeps the history when setOptions gets the same yUndoOpts object', () => {
      const doc = docWithText(editor, 'Hello')
      const yUndoOpts = { protectedNodes: new Set<string>() }
      const service = serviceOf(editor)
        .bindDoc(doc)
        .setOptions({ yUndoOpts })
        .connect()
      const before = undoManagerOf(editor)
      typeStep('!')

      service.setOptions({ yUndoOpts })
      expect(undoManagerOf(editor)).toBe(before)
      typeStep('?')
      expect(before?.undoStack.length).toBe(2)

      const view = viewOf(editor)
      expect(undo(view.state)).toBe(true)
      expect(textOf(editor)).toBe('Hello!')
      expect(undo(view.state)).toBe(true)
      expect(textOf(editor)).toBe('Hello')
    })

    it.each([0, 1])(
      'restores the same selection after %i reconnects when it undoes an edit from before them',
      (reconnects) => {
        const doc = docWithText(editor, 'Hello')
        const service = serviceOf(editor).bindDoc(doc).connect()
        typeStep(' world')

        for (let i = 0; i < reconnects; i++) service.mergeOptions({})
        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
        )

        expect(() => undo(view.state)).not.toThrow()
        expect(textOf(editor)).toBe('Hello')
        const { from, to } = view.state.selection
        expect(from).toBe(3)
        expect(to).toBe(3)

        expect(() => redo(view.state)).not.toThrow()
        expect(textOf(editor)).toBe('Hello world')
      }
    )

    it.each([0, 20])(
      'records one selection per stack item after %i reconnects',
      (reconnects) => {
        const doc = docWithText(editor, 'Hello')
        const service = serviceOf(editor).bindDoc(doc).connect()
        const undoManager = undoManagerOf(editor)!
        for (let i = 0; i < reconnects; i++) service.mergeOptions({})
        expect(undoManagerOf(editor)).toBe(undoManager)
        // The service removes its temporary `on` property after each view.
        expect(
          Object.getOwnPropertyDescriptor(undoManager, 'on')
        ).toBeUndefined()

        const view = viewOf(editor)
        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, 6))
        )
        undoManager.stopCapturing()
        view.dispatch(view.state.tr.insertText('!'))
        expect(textOf(editor)).toBe('Hello!')

        // Only the current binding writes a selection into the stack item.
        const stackItem = undoManager.undoStack.at(-1)!
        expect(stackItem.meta.size).toBe(1)
        const binding = ySyncPluginKey.getState(view.state)?.binding
        expect(stackItem.meta.has(binding)).toBe(true)

        view.dispatch(
          view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
        )
        expect(undo(view.state)).toBe(true)
        expect(textOf(editor)).toBe('Hello')
        // The selection is the same as without a reconnect. In y-prosemirror
        // 1.3.7 the undo keeps the selection that is current when it starts.
        expect(view.state.selection.from).toBe(1)

        expect(redo(view.state)).toBe(true)
        expect(textOf(editor)).toBe('Hello!')
      }
    )

    it.each([
      ['mergeOptions({})', () => serviceOf(editor).mergeOptions({})],
      [
        'setAwareness',
        (doc: Doc) => serviceOf(editor).setAwareness(createAwareness(doc)),
      ],
    ])('keeps a user undo manager working after %s', (_, reconnect) => {
      const doc = docWithText(editor, 'Hello')
      const undoManager = userUndoManager(doc)
      serviceOf(editor)
        .bindDoc(doc)
        .setOptions({ yUndoOpts: { undoManager } })
        .connect()
      typeStep(' world')

      reconnect(doc)
      expect(undoManagerOf(editor)).toBe(undoManager)
      typeStep('!')
      expect(undoManager.undoStack.length).toBe(2)

      const view = viewOf(editor)
      expect(undo(view.state)).toBe(true)
      expect(textOf(editor)).toBe('Hello world')
      expect(undo(view.state)).toBe(true)
      expect(textOf(editor)).toBe('Hello')
      expect(redo(view.state)).toBe(true)
      expect(textOf(editor)).toBe('Hello world')
    })

    it('does not destroy a user undo manager when the fragment changes', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      const undoManager = userUndoManager(first)
      const service = serviceOf(editor)
        .bindDoc(first)
        .setOptions({ yUndoOpts: { undoManager } })
        .connect()

      service.bindDoc(second)
      expect(undoManagerOf(editor)).toBe(undoManager)

      service.bindDoc(first)
      expect(undoManagerOf(editor)).toBe(undoManager)
      typeStep('!')
      expect(undoManager.undoStack.length).toBe(1)
      expect(undo(viewOf(editor).state)).toBe(true)
      expect(textOf(editor)).toBe('First')
    })

    it('connects a user undo manager that has `on` as a getter', () => {
      const doc = docWithText(editor, 'Hello')
      const undoManager = userUndoManager(doc)
      const on = undoManager.on.bind(undoManager)
      Object.defineProperty(undoManager, 'on', {
        get: () => on,
        configurable: true,
      })
      const service = serviceOf(editor)
        .bindDoc(doc)
        .setOptions({ yUndoOpts: { undoManager } })
        .connect()

      service.mergeOptions({})
      const descriptor = Object.getOwnPropertyDescriptor(undoManager, 'on')
      expect(descriptor?.get?.()).toBe(on)
      typeStep('!')
      expect(undoManager.undoStack.length).toBe(1)
      expect(undo(viewOf(editor).state)).toBe(true)
      expect(textOf(editor)).toBe('Hello')
    })

    it('makes a new default undo manager when the fragment changes', () => {
      const first = docWithText(editor, 'First')
      const second = docWithText(editor, 'Second')
      const service = serviceOf(editor).bindDoc(first).connect()
      const before = undoManagerOf(editor)!
      typeStep('!')
      expect(before.undoStack.length).toBe(1)

      service.bindDoc(second)
      const after = undoManagerOf(editor)
      expect(after).not.toBe(before)
      expect(after?.undoStack.length).toBe(0)
      undo(viewOf(editor).state)
      expect(textOf(editor)).toBe('Second')
      expect(fragmentText(editor, first)).toBe('First!')

      before.stopCapturing()
      changeAsSyncPlugin(first)
      expect(before.undoStack.length).toBe(1)
    })

    it('makes a new default undo manager when setOptions gets new yUndoOpts', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      const before = undoManagerOf(editor)!
      typeStep('!')

      service.setOptions({ yUndoOpts: { protectedNodes: new Set() } })
      const after = undoManagerOf(editor)
      expect(after).not.toBe(before)
      expect(after?.undoStack.length).toBe(0)

      before.stopCapturing()
      changeAsSyncPlugin(doc)
      expect(before.undoStack.length).toBe(1)
    })

    it('destroys the default undo manager on disconnect', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      const before = undoManagerOf(editor)!
      typeStep('!')
      expect(before.undoStack.length).toBe(1)

      service.disconnect()
      before.stopCapturing()
      changeAsSyncPlugin(doc)
      expect(before.undoStack.length).toBe(1)
    })
  })
})

describe('change the service while it is not connected', () => {
  let editor: Editor

  beforeEach(async () => {
    editor = await createEditor('Local')
  })

  afterEach(async () => {
    await settle()
    await editor.destroy()
  })

  it('only stores the values and returns the service', () => {
    const doc = docWithText(editor, 'Remote')
    const service = serviceOf(editor)

    expect(service.bindDoc(doc)).toBe(service)
    expect(service.bindXmlFragment(doc.getXmlFragment('prosemirror'))).toBe(
      service
    )
    expect(service.setAwareness(createAwareness(doc))).toBe(service)
    expect(service.setOptions({})).toBe(service)
    expect(service.mergeOptions({})).toBe(service)

    const { state } = viewOf(editor)
    expect(ySyncPluginKey.getState(state)).toBeUndefined()
    expect(yCursorPluginKey.getState(state)).toBeUndefined()
    expect(textOf(editor)).toBe('Local')
    expect(bindingObservers(doc)).toEqual({ deep: 0, afterAll: 0 })
  })

  it('uses the new values on the next connect after a disconnect', () => {
    const first = docWithText(editor, 'First')
    const second = docWithText(editor, 'Second')
    const awareness = createAwareness(second)
    const getSelection = spyGetSelection()
    const service = serviceOf(editor).bindDoc(first).connect()
    service.disconnect()

    service
      .bindDoc(second)
      .setAwareness(awareness)
      .setOptions({ yCursorOpts: { getSelection } })
    expect(textOf(editor)).toBe('First')
    expect(ySyncPluginKey.getState(viewOf(editor).state)).toBeUndefined()

    service.connect()
    expect(textOf(editor)).toBe('Second')
    expect(bindingObservers(first)).toEqual({ deep: 0, afterAll: 0 })

    typeAtEnd(editor, '!')
    expect(fragmentText(editor, second)).toBe('Second!')
    expect(fragmentText(editor, first)).toBe('First')

    focusAndSelect(editor)
    expect(getSelection).toHaveBeenCalled()
    expectCursorIn(awareness, second)
  })
})

describe('own copy of the options', () => {
  let editor: Editor

  beforeEach(async () => {
    editor = await createEditor()
  })

  afterEach(async () => {
    await settle()
    await editor.destroy()
  })

  it('does not write into the object given to setOptions', () => {
    const options: CollabServiceOptions = {}
    serviceOf(editor)
      .setOptions(options)
      .mergeOptions({ yCursorStateField: 'caret' })

    expect(options).toEqual({})
  })

  it('does not use later changes of the object given to setOptions', () => {
    const doc = docWithText(editor, 'Hello')
    const awareness = createAwareness(doc)
    const options: CollabServiceOptions = {}
    serviceOf(editor).bindDoc(doc).setAwareness(awareness).setOptions(options)
    const getSelection = spyGetSelection()
    options.yCursorOpts = { getSelection }

    serviceOf(editor).connect()
    focusAndSelect(editor)
    expect(awareness.getLocalState()?.cursor).toBeTruthy()
    expect(getSelection).not.toHaveBeenCalled()
  })
})
