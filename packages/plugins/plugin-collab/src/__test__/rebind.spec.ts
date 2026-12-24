import type { Editor } from '@milkdown/core'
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
  Awareness,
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

import { createEditor, serviceOf, syncDocs, textOf, viewOf } from './test-utils'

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

/// The undo manager of the running yUndo plugin.
/// A reconnect makes a new one, so it tells if a reconnect occurred.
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
      const awareness = new Awareness(first)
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
      const localAwareness = new Awareness(local)
      const remoteAwareness = new Awareness(remote)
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
      const undoManager = undoManagerOf(editor)
      expect(undoManager).toBeDefined()

      service.bindDoc(doc)
      service.bindXmlFragment(doc.getXmlFragment('prosemirror'))
      expect(undoManagerOf(editor)).toBe(undoManager)
    })
  })

  describe('setAwareness', () => {
    it('adds the cursor plugin at once', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      expect(yCursorPluginKey.getState(viewOf(editor).state)).toBeUndefined()

      const awareness = new Awareness(doc)
      expect(service.setAwareness(awareness)).toBe(service)
      expect(yCursorPluginKey.getState(viewOf(editor).state)).toBeDefined()
    })

    it('writes the cursor to the new awareness when the selection changes', () => {
      const doc = docWithText(editor, 'Hello')
      const awareness = new Awareness(doc)
      serviceOf(editor).bindDoc(doc).connect().setAwareness(awareness)
      expect(awareness.getLocalState()?.cursor).toBeUndefined()

      focusAndSelect(editor)
      expectCursorIn(awareness, doc)
    })

    it('does not use the old awareness after a change', () => {
      const doc = docWithText(editor, 'Hello')
      const first = new Awareness(doc)
      const second = new Awareness(doc)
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
      const awareness = new Awareness(doc)
      const service = serviceOf(editor)
        .bindDoc(doc)
        .setAwareness(awareness)
        .connect()
      const undoManager = undoManagerOf(editor)

      service.setAwareness(awareness)
      expect(undoManagerOf(editor)).toBe(undoManager)
    })
  })

  describe('setOptions and mergeOptions', () => {
    it('uses the new options of setOptions at once', () => {
      const doc = docWithText(editor, 'Hello')
      const awareness = new Awareness(doc)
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
      const awareness = new Awareness(doc)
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

    it('makes a new live undo manager after an options change', () => {
      const doc = docWithText(editor, 'Hello')
      const service = serviceOf(editor).bindDoc(doc).connect()
      const before = undoManagerOf(editor)

      service.mergeOptions({ yUndoOpts: { protectedNodes: new Set() } })
      expect(undoManagerOf(editor)).not.toBe(before)

      typeAtEnd(editor, '!')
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
    expect(service.setAwareness(new Awareness(doc))).toBe(service)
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
    const awareness = new Awareness(second)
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
    const awareness = new Awareness(doc)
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
