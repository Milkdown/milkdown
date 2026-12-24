import { computeDocDiff } from '@milkdown/prose'
import { Schema } from '@milkdown/prose/model'
import { EditorState, Plugin } from '@milkdown/prose/state'
import { EditorView } from '@milkdown/prose/view'
import { describe, expect, it } from 'vitest'

import type { DiffState } from '../types'

import { acceptDiffRange } from '../diff-commands'
import {
  createDiffPlugin,
  diffPluginKey,
  getPendingChanges,
  isChangeRejected,
} from '../diff-plugin'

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
  const base = doc(p(text('first')), p(text('second')))

  function review(target = doc(p(text('new')), p(text('second')))) {
    const state = EditorState.create({
      doc: base,
      plugins: [createDiffPlugin({ ignoreAttrs: {} }), sync],
    })
    return state.apply(
      state.tr.setMeta(diffPluginKey, { type: 'start', newDoc: target })
    )
  }

  function receive(state: EditorState, incoming: ReturnType<typeof doc>) {
    return state.apply(
      state.tr
        .replaceWith(0, state.doc.content.size, incoming.content)
        .setMeta(sync, { isChangeOrigin: true })
    )
  }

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

  it('allows a trailing repair only when it follows synchronization', () => {
    const state = review()
    const incoming = doc(p(text('first')), p(text('remote')))
    const origin = state.tr
      .replaceWith(0, base.content.size, incoming.content)
      .setMeta(sync, { isChangeOrigin: true })
    const next = state.apply(origin)
    const repair = () => next.tr.insert(next.doc.content.size, p())
    expect(
      next.apply(repair().setMeta('milkdownTrailingOrigin', next.tr))
    ).toBe(next)
    const fixed = next.apply(repair().setMeta('milkdownTrailingOrigin', origin))
    expect(fixed.doc.childCount).toBe(3)
    expect(
      diffPluginKey
        .getState(fixed)
        ?.newDoc.eq(doc(p(text('new')), p(text('remote')), p()))
    ).toBe(true)
  })

  it('rejects stale ranges but accepts the current merged block', () => {
    const state = review()
    const old = diffPluginKey.getState(state)!
    const next = receive(
      state,
      doc(p(text('extra')), p(text('first')), p(text('second')))
    )
    const current = diffPluginKey.getState(next)!
    expect(acceptDiffRange(old.changes[0])(next)).toBe(false)
    const merged = { fromA: 7, toA: 14, fromB: 7, toB: 12 }
    expect(acceptDiffRange(merged)(next)).toBe(false)
    expect(acceptDiffRange(current.changes[0])(next)).toBe(true)
    expect(acceptDiffRange({ ...merged, newDoc: current.newDoc })(next)).toBe(
      true
    )
    expect(acceptDiffRange({ ...merged, newDoc: old.newDoc })(next)).toBe(false)
  })

  it('refuses confirmation from a closed review at the same positions', () => {
    const state = review()
    const old = diffPluginKey.getState(state)!
    const incoming = receive(state, doc(p(text('other')), p(text('second'))))
    expect(diffPluginKey.getState(incoming)).toBeNull()
    const newDoc = doc(p(text('xyz')), p(text('second')))
    const next = incoming.apply(
      incoming.tr.setMeta(diffPluginKey, { type: 'start', newDoc })
    )
    const block = { fromA: 0, toA: 7, fromB: 0, toB: 5 }
    expect(acceptDiffRange({ ...block, newDoc: old.newDoc })(next)).toBe(false)
    expect(acceptDiffRange({ ...block, newDoc })(next)).toBe(true)
  })

  it('accepts only pending edits inside a partially rejected block', () => {
    const state = review(doc(p(text('XfirstY')), p(text('other'))))
    const next = state.apply(
      state.tr.setMeta(diffPluginKey, { type: 'reject', fromB: 1, toB: 2 })
    )
    const current = diffPluginKey.getState(next)!
    const block = { fromA: 0, toA: 7, fromB: 0, toB: 9, newDoc: current.newDoc }
    let result = next
    expect(
      acceptDiffRange(block)(next, (tr) => {
        result = next.apply(tr)
      })
    ).toBe(true)
    expect(result.doc.eq(doc(p(text('firstY')), p(text('second'))))).toBe(true)
    expect(getPendingChanges(diffPluginKey.getState(result)!)).toHaveLength(1)
  })

  it('keeps local edits locked but preserves a remote edit on accept', () => {
    const state = review()
    expect(state.apply(state.tr.insertText('local', 1))).toBe(state)
    const incoming = doc(p(text('first')), p(text('remote')))
    const next = receive(state, incoming)
    expect(next.doc.eq(incoming)).toBe(true)
    const target = diffPluginKey.getState(next)!.newDoc
    const expected = doc(p(text('new')), p(text('remote')))
    expect(target.eq(expected)).toBe(true)
    let result = next
    const range = { fromA: 0, toA: 7, fromB: 0, toB: 5, newDoc: target }
    expect(
      acceptDiffRange(range)(next, (tr) => {
        result = next.apply(tr)
      })
    ).toBe(true)
    expect(result.doc.eq(expected)).toBe(true)
    expect(diffPluginKey.getState(result)).toBeNull()
  })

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
    const state = review(doc(p(text('XfirstY')), p(text('second'))))
    const rejected = state.apply(
      state.tr.setMeta(diffPluginKey, { type: 'reject', fromB: 1, toB: 2 })
    )
    const incoming = doc(p(text('first')), p(text('remote')))
    expect(diffPluginKey.getState(rejected)?.active).toBe(true)
    const next = receive(rejected, incoming)
    expect(next.doc.eq(incoming)).toBe(true)
    expect(diffPluginKey.getState(next)).toBeNull()
  })
})
