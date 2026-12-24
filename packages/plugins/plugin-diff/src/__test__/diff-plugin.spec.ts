import { computeDocDiff } from '@milkdown/prose'
import { Schema } from '@milkdown/prose/model'
import { EditorState, Plugin } from '@milkdown/prose/state'
import { EditorView } from '@milkdown/prose/view'
import { describe, expect, it } from 'vitest'

import type { DiffConfig, DiffState } from '../types'

import {
  acceptDiffRangeCmd,
  rejectDiffChunkCmd,
  rejectDiffRangeCmd,
  startDiffReviewFromDocCmd,
} from '../diff-commands'
import {
  createDiffPlugin,
  diffPluginKey,
  getPendingChanges,
  getPendingUnits,
  isChangeRejected,
} from '../diff-plugin'
import { call, createEditor, diffStateOf, parse, viewOf } from './test-utils'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline' },
  },
})

function doc(...children: any[]) {
  return schema.node('doc', null, children)
}

function p(...content: any[]) {
  return schema.node('paragraph', null, content)
}

function text(str: string) {
  return schema.text(str)
}

function createDiffState(
  oldDoc: ReturnType<typeof doc>,
  newDoc: ReturnType<typeof doc>
): DiffState {
  const changes = computeDocDiff(oldDoc, newDoc)
  return {
    newDoc,
    changes,
    rejectedRanges: [],
    active: true,
  }
}

describe('isChangeRejected', () => {
  it('returns false when no rejected ranges', () => {
    expect(isChangeRejected({ fromB: 0, toB: 10 }, [])).toBe(false)
  })

  it('returns true when change overlaps a rejected range', () => {
    expect(
      isChangeRejected({ fromB: 5, toB: 15 }, [{ fromB: 10, toB: 20 }])
    ).toBe(true)
  })

  it('returns true when change is contained within a rejected range', () => {
    expect(
      isChangeRejected({ fromB: 12, toB: 18 }, [{ fromB: 10, toB: 20 }])
    ).toBe(true)
  })

  it('returns false when change is completely before rejected range', () => {
    expect(
      isChangeRejected({ fromB: 0, toB: 5 }, [{ fromB: 10, toB: 20 }])
    ).toBe(false)
  })

  it('returns false when change is completely after rejected range', () => {
    expect(
      isChangeRejected({ fromB: 25, toB: 30 }, [{ fromB: 10, toB: 20 }])
    ).toBe(false)
  })

  it('returns false when change is adjacent but not overlapping', () => {
    expect(
      isChangeRejected({ fromB: 20, toB: 25 }, [{ fromB: 10, toB: 20 }])
    ).toBe(false)
  })
})

describe('isChangeRejected - deletions', () => {
  const deletion = (fromA: number, toA: number) => ({
    fromA,
    toA,
    fromB: 5,
    toB: 5,
  })

  it('returns true for a rejected change that only deletes content', () => {
    expect(isChangeRejected(deletion(5, 9), [deletion(5, 9)])).toBe(true)
  })

  it('returns false for the deletion next to a rejected one', () => {
    expect(isChangeRejected(deletion(9, 14), [deletion(5, 9)])).toBe(false)
  })
})

describe('getPendingChanges', () => {
  it('returns all changes when no rejections', () => {
    const oldDoc = doc(p(text('hello')))
    const newDoc = doc(p(text('world')))
    const state = createDiffState(oldDoc, newDoc)

    const pending = getPendingChanges(state)
    expect(pending).toHaveLength(state.changes.length)
  })

  it('filters out rejected changes', () => {
    const oldDoc = doc(p(text('aaa')), p(text('bbb')))
    const newDoc = doc(p(text('xxx')), p(text('yyy')))
    const state = createDiffState(oldDoc, newDoc)

    expect(state.changes.length).toBeGreaterThanOrEqual(2)

    const firstChange = state.changes[0]!
    const stateWithRejection: DiffState = {
      ...state,
      rejectedRanges: [{ fromB: firstChange.fromB, toB: firstChange.toB }],
    }

    const pending = getPendingChanges(stateWithRejection)
    expect(pending.length).toBeLessThan(state.changes.length)
    expect(pending.every((c) => c !== firstChange)).toBe(true)
  })

  it('returns empty when all changes are rejected', () => {
    const oldDoc = doc(p(text('hello')))
    const newDoc = doc(p(text('world')))
    const state = createDiffState(oldDoc, newDoc)

    // Reject everything with a very wide range
    const stateWithRejection: DiffState = {
      ...state,
      rejectedRanges: [{ fromB: 0, toB: 999 }],
    }

    const pending = getPendingChanges(stateWithRejection)
    expect(pending).toHaveLength(0)
  })
})

describe('acceptAll with rejections', () => {
  it('pending changes exclude rejected ones for selective accept', () => {
    const oldDoc = doc(p(text('first')), p(text('second')), p(text('third')))
    const newDoc = doc(p(text('FIRST')), p(text('SECOND')), p(text('THIRD')))
    const state = createDiffState(oldDoc, newDoc)

    // Reject the second change
    const changes = state.changes
    expect(changes.length).toBeGreaterThanOrEqual(2)

    const secondChange = changes[1]!
    const stateWithRejection: DiffState = {
      ...state,
      rejectedRanges: [{ fromB: secondChange.fromB, toB: secondChange.toB }],
    }

    const pending = getPendingChanges(stateWithRejection)
    // Second change should be filtered out
    expect(pending.length).toBe(changes.length - 1)
    expect(
      pending.some(
        (c) => c.fromB === secondChange.fromB && c.toB === secondChange.toB
      )
    ).toBe(false)
  })
})

describe('rejectRange', () => {
  it('range-based rejection covers multiple sub-changes', () => {
    const oldDoc = doc(p(text('aaa')), p(text('bbb')), p(text('ccc')))
    const newDoc = doc(p(text('xxx')), p(text('yyy')), p(text('zzz')))
    const state = createDiffState(oldDoc, newDoc)

    const allChanges = state.changes
    expect(allChanges.length).toBeGreaterThanOrEqual(2)

    // Reject a wide range covering the first two changes in newDoc
    const rangeEnd = allChanges[1]!.toB
    const stateWithRejection: DiffState = {
      ...state,
      rejectedRanges: [{ fromB: 0, toB: rangeEnd }],
    }

    const pending = getPendingChanges(stateWithRejection)
    // Changes within the rejected range should be filtered
    for (const c of pending) {
      expect(c.toB > rangeEnd || c.fromB >= rangeEnd).toBe(true)
    }
  })
})

describe('sequential reject (regression: index drift)', () => {
  it('rejecting changes one by one using fromB/toB works correctly', () => {
    const oldDoc = doc(p(text('aaa')), p(text('bbb')), p(text('ccc')))
    const newDoc = doc(p(text('xxx')), p(text('yyy')), p(text('zzz')))
    let state = createDiffState(oldDoc, newDoc)

    const totalChanges = state.changes.length
    expect(totalChanges).toBeGreaterThanOrEqual(3)

    // Simulate rejecting changes one by one, always taking
    // the first pending change (like the UI would)
    for (let i = 0; i < totalChanges; i++) {
      const pending = getPendingChanges(state)
      if (pending.length === 0) break

      const change = pending[0]!
      state = {
        ...state,
        rejectedRanges: [
          ...state.rejectedRanges,
          { fromB: change.fromB, toB: change.toB },
        ],
      }
    }

    // All changes should now be rejected
    expect(getPendingChanges(state)).toHaveLength(0)
  })

  it('mixed accept and reject leaves correct pending count', () => {
    const oldDoc = doc(p(text('aaa')), p(text('bbb')), p(text('ccc')))
    const newDoc = doc(p(text('xxx')), p(text('yyy')), p(text('zzz')))
    const state = createDiffState(oldDoc, newDoc)

    const totalChanges = state.changes.length
    expect(totalChanges).toBeGreaterThanOrEqual(3)

    const firstPending = getPendingChanges(state)[0]!
    const afterReject: DiffState = {
      ...state,
      rejectedRanges: [{ fromB: firstPending.fromB, toB: firstPending.toB }],
    }

    // After one rejection, pending count decreases by 1
    expect(getPendingChanges(afterReject).length).toBe(totalChanges - 1)

    // Every remaining pending change differs from the rejected one.
    for (const c of getPendingChanges(afterReject)) {
      const overlaps = c.fromB < firstPending.toB && c.toB > firstPending.fromB
      expect(overlaps).toBe(false)
    }
  })
})

describe('auto-deactivate (regression: editor locked after all resolved)', () => {
  it('pending becomes empty after rejecting all changes one by one', () => {
    const oldDoc = doc(p(text('hello')), p(text('world')))
    const newDoc = doc(p(text('HELLO')), p(text('WORLD')))
    let state = createDiffState(oldDoc, newDoc)

    // Reject all one by one
    while (getPendingChanges(state).length > 0) {
      const change = getPendingChanges(state)[0]!
      state = {
        ...state,
        rejectedRanges: [
          ...state.rejectedRanges,
          { fromB: change.fromB, toB: change.toB },
        ],
      }
    }

    // The plugin would return null here (auto-deactivate),
    // verified by checking pending is empty
    expect(getPendingChanges(state)).toHaveLength(0)
  })

  it('reject does not interfere with unrelated changes', () => {
    const oldDoc = doc(p(text('aaa')), p(text('bbb')), p(text('ccc')))
    const newDoc = doc(p(text('xxx')), p(text('bbb')), p(text('zzz')))
    const state = createDiffState(oldDoc, newDoc)

    // Only 'aaa'→'xxx' and 'ccc'→'zzz' should be changes, 'bbb' unchanged
    const pending = getPendingChanges(state)
    expect(pending.length).toBeGreaterThanOrEqual(2)

    // Reject the first change
    const first = pending[0]!
    const afterReject: DiffState = {
      ...state,
      rejectedRanges: [{ fromB: first.fromB, toB: first.toB }],
    }

    // Second change should still be pending and correct
    const remaining = getPendingChanges(afterReject)
    expect(remaining.length).toBe(pending.length - 1)
    expect(remaining[0]!.fromB).not.toBe(first.fromB)
  })
})

describe('collaborative review', () => {
  const sync = new Plugin({})
  const isRemoteTransaction: NonNullable<DiffConfig['isRemoteTransaction']> = (
    tr
  ) => tr.getMeta(sync)?.remote === true
  const base = doc(p(text('first')), p(text('second')))

  function review(
    target = doc(p(text('new')), p(text('second'))),
    options: Partial<DiffConfig> = {},
    initial = base
  ) {
    const state = EditorState.create({
      doc: initial,
      plugins: [
        createDiffPlugin({ ignoreAttrs: {}, isRemoteTransaction, ...options }),
        sync,
      ],
    })
    return state.apply(
      state.tr.setMeta(diffPluginKey, { type: 'start', newDoc: target })
    )
  }

  function receive(state: EditorState, incoming: ReturnType<typeof doc>) {
    return state.apply(
      state.tr
        .replaceWith(0, state.doc.content.size, incoming.content)
        .setMeta(sync, { remote: true })
    )
  }

  it('keeps a proposal that already omits a remotely removed placeholder', () => {
    const target = doc(p(text('new')), p(text('second')))
    const state = review(
      target,
      {},
      doc(p(text('first')), p(text('second')), p())
    )
    const next = receive(state, base)
    expect(next.doc.eq(base)).toBe(true)
    expect(diffPluginKey.getState(next)?.newDoc.eq(target)).toBe(true)
  })

  it('blocks local history shortcuts only while reviewing', () => {
    const state = review()
    const view = new EditorView(null, { state })
    const key = (key: string, shiftKey = false) => {
      const mac = /Mac/.test(navigator.platform)
      const event = new KeyboardEvent('keydown', {
        key,
        keyCode: key.toUpperCase().charCodeAt(0),
        shiftKey,
        ctrlKey: !mac,
        metaKey: mac,
      })
      return view.someProp('handleKeyDown', (handle) => handle(view, event))
    }
    try {
      expect(key('z')).toBe(true)
      expect(key('y')).toBe(true)
      expect(key('Z', true)).toBe(true)
      expect(key('a')).toBeFalsy()
      view.dispatch(state.tr.setMeta(diffPluginKey, { type: 'clear' }))
      expect(key('z')).toBeFalsy()
    } finally {
      view.destroy()
    }
  })

  it('keeps rejected changes on a sync with identical content', () => {
    const state = review(doc(p(text('XfirstY')), p(text('second'))))
    const rejected = state.apply(
      state.tr.setMeta(diffPluginKey, { type: 'reject', fromB: 1, toB: 2 })
    )
    const before = diffPluginKey.getState(rejected)
    expect(before?.rejectedRanges).toHaveLength(1)
    expect(diffPluginKey.getState(receive(rejected, base))).toBe(before)
  })

  it('blocks changes by default and ignores unrelated metadata', () => {
    const incoming = doc(p(text('first')), p(text('remote')))
    const locked = review(undefined, { isRemoteTransaction: undefined })
    expect(receive(locked, incoming)).toBe(locked)
    const state = review()
    expect(
      state.apply(
        state.tr.insertText('local', 1).setMeta(sync, { isChangeOrigin: true })
      )
    ).toBe(state)
  })

  it('reports an interrupted review once after the view updates', () => {
    const reasons: string[] = []
    const state = review(undefined, {
      onReviewInvalidated: (reason) => reasons.push(reason),
    })
    const view = new EditorView(null, { state })
    try {
      view.updateState(
        receive(state, doc(p(text('conflict')), p(text('second'))))
      )
      view.dispatch(view.state.tr)
      expect(reasons).toEqual(['conflict'])
    } finally {
      view.destroy()
    }
  })

  it('keeps local edits locked but preserves a remote edit on accept', async () => {
    const editor = await createEditor('first\n\nsecond', {
      isRemoteTransaction,
    })
    try {
      const view = viewOf(editor)
      view.updateState(
        view.state.reconfigure({ plugins: [...view.state.plugins, sync] })
      )
      call(
        editor,
        startDiffReviewFromDocCmd.key,
        parse(editor, 'new\n\nsecond')
      )
      const original = view.state
      expect(original.apply(original.tr.insertText('local', 1))).toBe(original)
      const old = diffStateOf(editor)!
      const incoming = parse(editor, 'first\n\nremote')
      view.updateState(receive(original, incoming))
      const current = diffStateOf(editor)!
      const block = { fromA: 0, toA: 7, fromB: 0, toB: 5 }
      const stale = { ...block, version: old.version }
      expect(call(editor, acceptDiffRangeCmd.key, stale)).toBe(false)
      expect(call(editor, rejectDiffRangeCmd.key, stale)).toBe(false)
      expect(view.state.doc.eq(incoming)).toBe(true)
      expect(
        call(editor, acceptDiffRangeCmd.key, {
          ...block,
          version: current.version,
        })
      ).toBe(true)
      expect(view.state.doc.eq(parse(editor, 'new\n\nremote'))).toBe(true)
      expect(diffStateOf(editor)).toBeNull()
    } finally {
      await editor.destroy()
    }
  })

  it.each(['accept', 'reject'])(
    'allows %s only for a current unit after sync',
    async (action) => {
      const editor = await createEditor('first\n\nsecond', {
        isRemoteTransaction,
      })
      try {
        const view = viewOf(editor)
        view.updateState(
          view.state.reconfigure({ plugins: [...view.state.plugins, sync] })
        )
        call(
          editor,
          startDiffReviewFromDocCmd.key,
          parse(editor, 'FIRST\n\nsecond')
        )
        const old = getPendingUnits(diffStateOf(editor)!)[0]!
        const incoming = parse(editor, 'first\n\nremote')
        view.updateState(receive(view.state, incoming))
        const current = getPendingUnits(diffStateOf(editor)!)[0]!
        const command =
          action === 'accept' ? acceptDiffRangeCmd : rejectDiffRangeCmd
        expect(call(editor, command.key, old)).toBe(false)
        expect(view.state.doc.eq(incoming)).toBe(true)
        expect(call(editor, command.key, current)).toBe(true)
        const expected =
          action === 'accept' ? parse(editor, 'FIRST\n\nremote') : incoming
        expect(view.state.doc.eq(expected)).toBe(true)
        expect(diffStateOf(editor)).toBeNull()
      } finally {
        await editor.destroy()
      }
    }
  )

  it('moves the proposal when a collaborator inserts a block before it', () => {
    const incoming = doc(p(text('extra')), p(text('first')), p(text('second')))
    const next = receive(review(), incoming)
    const target = diffPluginKey.getState(next)!.newDoc
    expect(
      target.eq(doc(p(text('extra')), p(text('new')), p(text('second'))))
    ).toBe(true)
  })

  it('ends the review when both edits touch the same block', () => {
    const incoming = doc(p(text('remote')), p(text('second')))
    const next = receive(review(), incoming)
    expect(next.doc.eq(incoming)).toBe(true)
    expect(diffPluginKey.getState(next)).toBeNull()
  })

  it('ends the review if a repeated block makes the insertion ambiguous', () => {
    const incoming = doc(p(text('first')), p(text('first')), p(text('second')))
    const next = receive(review(), incoming)
    expect(next.doc.eq(incoming)).toBe(true)
    expect(diffPluginKey.getState(next)).toBeNull()
  })

  it('does not reintroduce a rejected change on a remote edit', () => {
    const reasons: string[] = []
    const state = review(doc(p(text('XfirstY')), p(text('second'))), {
      onReviewInvalidated: (reason) => reasons.push(reason),
    })
    const rejected = state.apply(
      state.tr.setMeta(diffPluginKey, { type: 'reject', fromB: 1, toB: 2 })
    )
    const incoming = doc(p(text('first')), p(text('remote')))
    expect(diffPluginKey.getState(rejected)?.active).toBe(true)
    const next = receive(rejected, incoming)
    const view = new EditorView(null, { state: rejected })
    try {
      view.updateState(next)
      expect(reasons).toEqual(['rejected-changes'])
    } finally {
      view.destroy()
    }
    expect(next.doc.eq(incoming)).toBe(true)
    expect(diffPluginKey.getState(next)).toBeNull()
  })
})

describe('the version of captured units', () => {
  it('keeps a unit valid after a reject of another unit', async () => {
    const editor = await createEditor('one\n\ntwo\n\nthree\n\nfour')
    try {
      call(
        editor,
        startDiffReviewFromDocCmd.key,
        parse(editor, 'ONE\n\ntwo\n\nTHREE\n\nFOUR')
      )
      const units = getPendingUnits(diffStateOf(editor)!)
      const version = diffStateOf(editor)!.version
      expect(call(editor, rejectDiffRangeCmd.key, units[0])).toBe(true)
      expect(diffStateOf(editor)!.version).toBe(version)
      expect(call(editor, acceptDiffRangeCmd.key, units[1])).toBe(true)
      expect(
        viewOf(editor).state.doc.eq(
          parse(editor, 'one\n\ntwo\n\nTHREE\n\nfour')
        )
      ).toBe(true)
    } finally {
      await editor.destroy()
    }
  })

  it('applies a kept unit to the same change after an index reject', async () => {
    const editor = await createEditor('one\n\ntwo\n\nthree\n\nfour')
    try {
      call(
        editor,
        startDiffReviewFromDocCmd.key,
        parse(editor, 'ONE\n\ntwo\n\nTHREE\n\nFOUR')
      )
      // A delayed action keeps the unit of THREE, not its index.
      const three = getPendingUnits(diffStateOf(editor)!)[1]
      expect(call(editor, rejectDiffChunkCmd.key, 0)).toBe(true)
      expect(call(editor, acceptDiffRangeCmd.key, three)).toBe(true)
      expect(
        viewOf(editor).state.doc.eq(
          parse(editor, 'one\n\ntwo\n\nTHREE\n\nfour')
        )
      ).toBe(true)
    } finally {
      await editor.destroy()
    }
  })

  it('rejects a unit that an accept made stale', async () => {
    const editor = await createEditor('one\n\ntwo\n\nthree')
    try {
      call(
        editor,
        startDiffReviewFromDocCmd.key,
        parse(editor, 'one extra text\n\ntwo\n\nTHREE')
      )
      const units = getPendingUnits(diffStateOf(editor)!)
      expect(call(editor, acceptDiffRangeCmd.key, units[0])).toBe(true)
      const accepted = viewOf(editor).state.doc
      expect(call(editor, acceptDiffRangeCmd.key, units[1])).toBe(false)
      expect(viewOf(editor).state.doc.eq(accepted)).toBe(true)
    } finally {
      await editor.destroy()
    }
  })
})
