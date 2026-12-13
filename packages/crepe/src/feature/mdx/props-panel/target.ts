import type {
  MdxComponentSpec,
  MdxComponentsConfig,
  MdxPropSpec,
} from '@milkdown/kit/plugin/mdx'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorState, Transaction } from '@milkdown/kit/prose/state'

import { NodeSelection } from '@milkdown/kit/prose/state'
import { ReplaceAroundStep } from '@milkdown/kit/prose/transform'

const JSX_TYPES: ReadonlySet<string> = new Set(['mdx_jsx_flow', 'mdx_jsx_text'])

const isJsx = (node: Node | null | undefined): node is Node =>
  !!node && JSX_TYPES.has(node.type.name)

/// The JSX element that the selection is on: the one that is selected,
/// or else the closest one around the selection.
export function closestJsx(
  state: EditorState
): { pos: number; node: Node } | null {
  const { selection } = state
  if (selection instanceof NodeSelection && isJsx(selection.node))
    return { pos: selection.from, node: selection.node }

  const { $from } = selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth)
    if (isJsx(node)) return { pos: $from.before(depth), node }
  }
  return null
}

/// The element that the panel is for.
export interface PropsTarget {
  pos: number
  node: Node
  name: string
  spec: MdxComponentSpec
  props: Record<string, MdxPropSpec>
}

/// The element that the panel is for, if any. It is the closest JSX
/// element of the selection, when the editor is editable and the element
/// is of a known component that has props. An element in it or around it
/// does not count.
export function findPropsTarget(
  state: EditorState,
  config: MdxComponentsConfig,
  editable: boolean
): PropsTarget | null {
  if (!editable) return null
  const found = closestJsx(state)
  if (!found) return null
  return targetAt(found.pos, found.node, config)
}

/// The target of the element at `pos`, if it is one.
/// Whether the line of text at `pos` can have one line only in the
/// markdown: a heading, or a line in a table. A paragraph can go on
/// in the next line.
export function isSingleLine(state: EditorState, pos: number): boolean {
  const $pos = state.doc.resolve(pos)
  return $pos.parent.type.name !== 'paragraph' || isInTable(state, pos)
}

/// Whether `pos` is in a table. A `|` there ends the cell.
export function isInTable(state: EditorState, pos: number): boolean {
  const $pos = state.doc.resolve(pos)
  for (let depth = $pos.depth; depth > 0; depth--)
    if ($pos.node(depth).type.name === 'table') return true
  return false
}

/// The target of the element at `pos`, if it is one.
export function targetAt(
  pos: number,
  node: Node | null | undefined,
  config: MdxComponentsConfig
): PropsTarget | null {
  if (!isJsx(node)) return null
  const name = node.attrs.name as string | null
  if (name == null || !Object.hasOwn(config.components, name)) return null
  const spec = config.components[name]!
  const props = spec.props
  if (!props || Object.keys(props).length === 0) return null
  return { pos, node, name, spec, props }
}

/// Which element the selection is on, and a number that changes when it
/// is on another one. The element keeps its number while the document
/// changes around it or its attributes change.
export interface TargetState {
  pos: number | null
  name: string | null
  serial: number
}

export const initialTargetState = (state: EditorState): TargetState => {
  const found = closestJsx(state)
  return {
    pos: found?.pos ?? null,
    name: (found?.node.attrs.name as string | null | undefined) ?? null,
    serial: 0,
  }
}

// Where the element that was at `pos` is after the transaction, or
// `null` when it is not in the document any more. A step that keeps the
// content of the element and changes what is around it, as a change of
// its attributes does, keeps the element. Any other step that takes its
// start away puts another node there, even one of the same component.
// A node that is put in right before the element moves the element, and
// is not the element.
function follow(tr: Transaction, pos: number): number | null {
  let at = pos
  const kept = tr.steps.every((step, index) => {
    const map = tr.mapping.maps[index]!
    // Whether the step takes away the start of the element. The ranges
    // of the map tell it. A range that only puts something in has no
    // size in the old document, and takes nothing away.
    let taken = false
    map.forEach((oldStart, oldEnd) => {
      if (oldStart <= at && at < oldEnd) taken = true
    })
    at = map.map(at, 1)
    return !taken || step instanceof ReplaceAroundStep
  })
  return kept ? at : null
}

export function applyTargetState(
  tr: Transaction,
  prev: TargetState,
  state: EditorState
): TargetState {
  const found = closestJsx(state)
  const pos = found?.pos ?? null
  const name = (found?.node.attrs.name as string | null | undefined) ?? null
  if (pos == null && prev.pos == null) return prev
  if (pos === prev.pos && name === prev.name && !tr.docChanged) return prev

  const same =
    pos != null &&
    prev.pos != null &&
    name === prev.name &&
    follow(tr, prev.pos) === pos
  return { pos, name, serial: same ? prev.serial : prev.serial + 1 }
}
