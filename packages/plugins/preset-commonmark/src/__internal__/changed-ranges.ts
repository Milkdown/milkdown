import type { Node } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'
import type { Step } from '@milkdown/prose/transform'

import {
  AddMarkStep,
  AddNodeMarkStep,
  AttrStep,
  RemoveMarkStep,
  RemoveNodeMarkStep,
} from '@milkdown/prose/transform'

// The range that a step changes without a change of its size. Its map is
// empty, so the map does not give this range.
function targetOf(step: Step): [number, number] | null {
  if (step instanceof AddMarkStep || step instanceof RemoveMarkStep)
    return [step.from, step.to]
  if (
    step instanceof AttrStep ||
    step instanceof AddNodeMarkStep ||
    step instanceof RemoveNodeMarkStep
  )
    return [step.pos, step.pos + 1]
  return null
}

/// The ranges that the steps of the transactions changed, in the last
/// document. A range stays only when `keep` returns true for it. `keep` gets
/// the document right after the step, and the range in that document.
///
/// With `replacedOnly`, a step that changes a mark or an attribute gives no
/// range. Only a replace brings new content.
///
/// Each range is mapped through each later step, so few kept ranges keep
/// this fast for a transaction with many steps.
export function changedRanges(
  trs: readonly Transaction[],
  keep: (doc: Node, from: number, to: number) => boolean,
  replacedOnly = false
): [number, number][] {
  let ranges: [number, number][] = []
  trs.forEach((tr) => {
    tr.steps.forEach((step, index) => {
      const map = tr.mapping.maps[index]!
      ranges = ranges.map(([from, to]) => [map.map(from, -1), map.map(to, 1)])

      const doc = tr.docs[index + 1] ?? tr.doc
      const add = (from: number, to: number) => {
        if (keep(doc, from, to)) ranges.push([from, to])
      }
      map.forEach((_oldFrom, _oldTo, from, to) => add(from, to))
      const target = replacedOnly ? null : targetOf(step)
      if (target) add(...target)
    })
  })
  return ranges
}
