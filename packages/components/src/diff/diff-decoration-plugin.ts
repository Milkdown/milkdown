import type { CommandManager } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { DiffState } from '@milkdown/plugin-diff'
import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import {
  acceptableRange,
  acceptDiffRangeCmd,
  diffPluginKey,
  getPendingUnits,
  rejectDiffRangeCmd,
} from '@milkdown/plugin-diff'
import { DOMSerializer } from '@milkdown/prose/model'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import type { ChangeSegment, MergedChange } from './merge-changes'

import { withMeta } from '../__internal__/meta'
import {
  DIFF_CLASS_PREFIX as CLASS_PREFIX,
  diffComponentConfig,
} from './config'
import {
  addBlockDeletionDecorations,
  collectTopLevelNodes,
  hasBlockContent,
  isBlockSpanning,
  snapToBlockBoundary,
} from './doc-utils'
import { mergeBlockChanges, splitCrossBoundaryChange } from './merge-changes'

const diffDecorationKey = new PluginKey<DecorationSet>(
  'MILKDOWN_DIFF_DECORATION'
)

type ChangeKey = (
  kind: 'added' | 'controls',
  isBlock: boolean,
  change: { fromA: number; toA: number; fromB: number; toB: number }
) => string

// ProseMirror keeps the DOM of a widget whose key is the same, with the
// change in the closure of its buttons. So the key names that change: its
// ranges, in the document under review. The key also names the layout.
// An edit of the old document can keep the ranges but change the layout
// from inline to block. Then the widget needs a new element and a new side.
//
// The review id comes from the target doc. A new review or a sync that
// moves the review gives a new target, so its widgets are made again. An
// accept or a reject keeps the target, so the widgets of the other changes
// keep their DOM. Each plugin instance makes its own ids, so editors share
// no state.
function createChangeKeys(): (newDoc: Node) => ChangeKey {
  const reviewIds = new WeakMap<Node, number>()
  let nextReviewId = 0

  return (newDoc) => {
    let reviewId = reviewIds.get(newDoc)
    if (reviewId === undefined) {
      reviewId = nextReviewId++
      reviewIds.set(newDoc, reviewId)
    }
    return (kind, isBlock, change) =>
      `${kind}-${isBlock ? 'block' : 'inline'}-${reviewId}-${change.fromA}-${change.toA}-${change.fromB}-${change.toB}`
  }
}

export const diffDecorationPlugin = $prose((ctx) => {
  const changeKeysFor = createChangeKeys()
  return new Plugin<DecorationSet>({
    key: diffDecorationKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, decorations, _oldState, newState) {
        const diffState = diffPluginKey.getState(newState)
        if (!diffState?.active) return DecorationSet.empty

        // A rebuild costs a full diff, so only a dispatched action or a
        // doc change earns one. A selection change reuses the mapped set.
        if (tr.getMeta(diffPluginKey) || tr.docChanged)
          return buildDecorations(
            ctx,
            newState.doc,
            diffState,
            changeKeysFor(diffState.newDoc),
            // Read each time, so the labels follow a change of the config.
            ctx.get(diffComponentConfig.key)
          )

        return decorations.map(tr.mapping, tr.doc)
      },
    },
    props: {
      decorations(state) {
        return diffDecorationKey.getState(state) ?? DecorationSet.empty
      },
    },
    // A change of the labels makes no transaction, and a rebuild keeps
    // the DOM of a widget whose key is the same. So the buttons that are
    // drawn take the new labels here.
    //
    // A change of `editable` with `setProps` also makes no transaction,
    // and does not make the decorations again. The view calls `update`
    // after `setProps` and after each new state, also after it draws new
    // widgets. So `update` sets the accept buttons for a read-only view.
    view(view) {
      const slice = ctx.use(diffComponentConfig.key)
      const setLabels = (config: {
        acceptLabel: string
        rejectLabel: string
      }) => {
        const setText = (name: string, label: string) =>
          view.dom
            .querySelectorAll(
              `.${CLASS_PREFIX}-controls > .${CLASS_PREFIX}-${name}`
            )
            .forEach((button) => {
              button.textContent = label
            })
        setText('accept', config.acceptLabel)
        setText('reject', config.rejectLabel)
      }
      slice.on(setLabels)
      syncAcceptButtons(view)
      return {
        update: syncAcceptButtons,
        destroy: () => slice.off(setLabels),
      }
    },
  })
})

/// Disable each accept button in a read-only view, and each accept button
/// of a chunk that an accept cannot apply. A reject does not change the
/// document, so the reject buttons stay enabled.
function syncAcceptButtons(view: EditorView): void {
  const editable = view.editable
  view.dom
    .querySelectorAll<HTMLButtonElement>(
      `.${CLASS_PREFIX}-controls > .${CLASS_PREFIX}-accept`
    )
    .forEach((button) => {
      setAcceptEnabled(button, editable && button.dataset.canAccept === 'true')
    })
}

function setAcceptEnabled(button: HTMLButtonElement, enabled: boolean): void {
  if (button.disabled === !enabled) return
  button.disabled = !enabled
  if (enabled) button.removeAttribute('aria-disabled')
  else button.setAttribute('aria-disabled', 'true')
}

withMeta(diffDecorationPlugin, {
  displayName: 'Prose<diffDecoration>',
  group: 'DiffComponent',
})

// ---------------------------------------------------------------------------
// Decoration builders
// ---------------------------------------------------------------------------

interface CrossBoundaryOptions {
  doc: Node
  newDoc: Node
  segments: ChangeSegment[]
  change: MergedChange
  commands: CommandManager
  isEditable: () => boolean
  changeKey: ChangeKey
  canAccept: boolean
  acceptLabel: string
  rejectLabel: string
  decorations: Decoration[]
}

/// Render a cross-boundary change as a separate inline decoration and
/// block decoration.
function addCrossBoundaryDecorations({
  doc,
  newDoc,
  segments,
  change,
  commands,
  isEditable,
  changeKey,
  canAccept,
  acceptLabel,
  rejectLabel,
  decorations,
}: CrossBoundaryOptions): void {
  for (let j = 0; j < segments.length; j++) {
    const seg = segments[j]!
    const segDeletion = seg.fromA < seg.toA
    const segInsertion = seg.fromB < seg.toB

    if (segDeletion) {
      if (seg.isBlock) {
        addBlockDeletionDecorations(doc, seg.fromA, seg.toA, decorations)
      } else {
        decorations.push(
          Decoration.inline(seg.fromA, seg.toA, {
            class: `${CLASS_PREFIX}-removed`,
          })
        )
      }
    }

    if (segInsertion) {
      const widgetPos = seg.isBlock
        ? snapToBlockBoundary(doc, segDeletion ? seg.toA : seg.fromA)
        : segDeletion
          ? seg.toA
          : seg.fromA
      const widget = createInsertedWidget(newDoc, seg, seg.isBlock)
      decorations.push(
        Decoration.widget(widgetPos, widget, {
          side: -1,
          key: `${changeKey('added', seg.isBlock, change)}-${j}`,
        })
      )
    }
  }

  // The whole change shares one set of controls, at a block boundary.
  const lastSeg = segments[segments.length - 1]!
  const lastSegEnd = lastSeg.isBlock
    ? lastSeg.fromA < lastSeg.toA
      ? lastSeg.toA
      : lastSeg.fromA
    : change.toA
  const controlsPos = snapToBlockBoundary(doc, lastSegEnd)
  const controls = createControlsWidget({
    commands,
    isEditable,
    isBlockLevel: true,
    change,
    canAccept,
    acceptLabel,
    rejectLabel,
  })
  decorations.push(
    Decoration.widget(controlsPos, controls, {
      side: -1,
      key: controlsKey(changeKey, true, change, canAccept),
    })
  )
}

/// The chunks that the diff component shows, each with an accept and a
/// reject button. A unit of changes applies only as a whole, so each
/// chunk covers whole units, and the buttons act on whole units. A chunk
/// around a custom block grows only as far as the accept can apply it as
/// it is. Chunks never overlap. See `mergeBlockChanges`.
export function chunksOf(
  doc: Node,
  diffState: DiffState,
  customBlockTypes: Set<string>
): MergedChange[] {
  return mergeBlockChanges(
    getPendingUnits(diffState),
    doc,
    diffState.newDoc,
    customBlockTypes,
    (range) => {
      const applied = acceptableRange(diffState, doc, range)
      return (
        applied != null &&
        applied.fromA === range.fromA &&
        applied.toA === range.toA &&
        applied.fromB === range.fromB &&
        applied.toB === range.toB
      )
    }
  )
}

function buildDecorations(
  ctx: Ctx,
  doc: Node,
  diffState: DiffState,
  changeKey: ChangeKey,
  config: {
    customBlockTypes: string[]
    acceptLabel: string
    rejectLabel: string
  }
): DecorationSet {
  const decorations: Decoration[] = []
  const commands = ctx.get(commandsCtx)
  const isEditable = () => ctx.get(editorViewCtx).editable
  const customBlockTypes = new Set(config.customBlockTypes)
  const mergedChanges = chunksOf(doc, diffState, customBlockTypes)

  for (const change of mergedChanges) {
    // A chunk that an accept cannot apply shows a disabled accept button.
    const canAccept = acceptableRange(diffState, doc, change) != null
    const isDeletion = change.fromA < change.toA
    const isInsertion = change.fromB < change.toB

    const deletionSpansBlocks =
      isDeletion && isBlockSpanning(doc, change.fromA, change.toA)
    const deletionHasBlocks =
      isDeletion && hasBlockContent(doc, change.fromA, change.toA)
    const insertionHasBlocks =
      isInsertion && hasBlockContent(diffState.newDoc, change.fromB, change.toB)

    // A change that stays inside one top-level block of the old doc
    // renders inline, for example a text edit in a list item or a
    // blockquote. The old-doc slice can hold sub-block nodes while the
    // edit itself stays inline-level. This path needs both sides free of
    // block content, because a block node inside a `<span>` is invalid
    // DOM.
    const deletionWithinSingleBlock =
      isDeletion &&
      !deletionSpansBlocks &&
      !deletionHasBlocks &&
      !change.isCustomBlock &&
      !insertionHasBlocks
    const isBlockLevel =
      (deletionSpansBlocks || deletionHasBlocks || insertionHasBlocks) &&
      !deletionWithinSingleBlock

    // A split into an inline segment and a block segment keeps both the
    // text change and the added blocks visible.
    if (isBlockLevel && !change.isCustomBlock) {
      const segments = splitCrossBoundaryChange(doc, diffState.newDoc, change)
      if (segments) {
        addCrossBoundaryDecorations({
          doc,
          newDoc: diffState.newDoc,
          segments,
          change,
          commands,
          isEditable,
          changeKey,
          canAccept,
          acceptLabel: config.acceptLabel,
          rejectLabel: config.rejectLabel,
          decorations,
        })
        continue
      }
    }

    // Non-split path: render the change as one decoration.
    if (isDeletion) {
      if (change.isCustomBlock || isBlockLevel) {
        addBlockDeletionDecorations(doc, change.fromA, change.toA, decorations)
      } else {
        decorations.push(
          Decoration.inline(change.fromA, change.toA, {
            class: `${CLASS_PREFIX}-removed`,
          })
        )
      }
    }

    const rawWidgetPos = isDeletion ? change.toA : change.fromA
    const widgetPos = isBlockLevel
      ? snapToBlockBoundary(doc, rawWidgetPos)
      : rawWidgetPos

    if (isInsertion) {
      const widget = createInsertedWidget(
        diffState.newDoc,
        change,
        isBlockLevel
      )
      decorations.push(
        Decoration.widget(widgetPos, widget, {
          side: -1,
          key: changeKey('added', isBlockLevel, change),
        })
      )
    }

    const controls = createControlsWidget({
      commands,
      isEditable,
      isBlockLevel,
      change,
      canAccept,
      acceptLabel: config.acceptLabel,
      rejectLabel: config.rejectLabel,
    })
    decorations.push(
      Decoration.widget(widgetPos, controls, {
        side: isBlockLevel ? -1 : 1,
        key: controlsKey(changeKey, isBlockLevel, change, canAccept),
      })
    )
  }

  return DecorationSet.create(doc, decorations)
}

// ---------------------------------------------------------------------------
// Widget creators
// ---------------------------------------------------------------------------

function createInsertedWidget(
  newDoc: Node,
  change: { fromB: number; toB: number },
  isBlockLevel: boolean
): HTMLElement {
  const dom = document.createElement(isBlockLevel ? 'div' : 'span')
  dom.className = `${CLASS_PREFIX}-added`
  dom.contentEditable = 'false'
  if (isBlockLevel) dom.classList.add(`${CLASS_PREFIX}-added-block`)

  const serializer = DOMSerializer.fromSchema(newDoc.type.schema)

  // A range aligned to complete top-level blocks serializes node by
  // node. This keeps the HTML structure of a complex node such as a
  // table, which slice serialization reduces to bare cell content.
  if (isBlockLevel) {
    const nodes = collectTopLevelNodes(newDoc, change.fromB, change.toB)
    if (nodes.length > 0) {
      const fragment = document.createDocumentFragment()
      for (const node of nodes) {
        fragment.appendChild(serializer.serializeNode(node))
      }
      dom.appendChild(fragment)
      return dom
    }
  }

  const slice = newDoc.slice(change.fromB, change.toB)
  const fragment = serializer.serializeFragment(slice.content)
  dom.appendChild(fragment)

  // Serialization can yield no visible content. Plain text is the
  // fallback, unless the result holds an image or a media element.
  if (
    !dom.textContent?.trim() &&
    !dom.querySelector('img, video, audio, canvas, svg')
  ) {
    const fallback = newDoc.textBetween(change.fromB, change.toB, '\n', '\n')
    if (fallback.trim()) {
      dom.textContent = fallback
    }
  }

  return dom
}

/// The key of the controls of `change`. It holds `canAccept`, so the
/// widget is made again when the state of its accept button changes.
function controlsKey(
  changeKey: ChangeKey,
  isBlockLevel: boolean,
  change: MergedChange,
  canAccept: boolean
): string {
  const key = changeKey('controls', isBlockLevel, change)
  return canAccept ? key : `${key}-no-accept`
}

interface ControlsWidgetOptions {
  commands: CommandManager
  /// `false` in a read-only view. Then an accept does nothing.
  isEditable: () => boolean
  isBlockLevel: boolean
  change: MergedChange
  /// When `false`, the accept button is disabled.
  canAccept: boolean
  acceptLabel: string
  rejectLabel: string
}

function createControlsWidget({
  commands,
  isEditable,
  isBlockLevel,
  change,
  canAccept,
  acceptLabel,
  rejectLabel,
}: ControlsWidgetOptions): HTMLElement {
  const dom = document.createElement(isBlockLevel ? 'div' : 'span')
  dom.className = `${CLASS_PREFIX}-controls`
  dom.contentEditable = 'false'
  if (isBlockLevel) dom.classList.add(`${CLASS_PREFIX}-controls-block`)

  const handler = (action: 'accept' | 'reject') => (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
    // An accept changes the document, and a read-only view does not take
    // a change. A reject keeps the document as it is.
    if (action === 'accept' && !isEditable()) return
    // A range-based command covers both a custom block and a split
    // cross-boundary change. The range has no version: each doc change
    // and each action makes the widgets again, and a widget keeps its DOM
    // only when its key, and so its change, is the same. So the change in
    // this closure is always a current one.
    const range = {
      fromA: change.fromA,
      toA: change.toA,
      fromB: change.fromB,
      toB: change.toB,
    }
    const key =
      action === 'accept' ? acceptDiffRangeCmd.key : rejectDiffRangeCmd.key
    commands.call(key, range)
  }

  // A mousedown that reaches the editor focuses it, and the browser scrolls
  // to the caret. The button then moves away before the mouse goes up, and
  // the click does not reach it. ProseMirror ignores an event when its
  // default is prevented, so the event can still bubble to other listeners.
  const keepInPlace = (e: Event) => {
    e.preventDefault()
  }

  // On the controls, so a press on a disabled button, or between the
  // buttons, does not focus the editor either.
  dom.addEventListener('mousedown', keepInPlace)

  const acceptBtn = document.createElement('button')
  acceptBtn.className = `${CLASS_PREFIX}-accept`
  acceptBtn.textContent = acceptLabel
  acceptBtn.addEventListener('click', handler('accept'))
  // The plugin view also disables the button in a read-only view.
  acceptBtn.dataset.canAccept = String(canAccept)
  setAcceptEnabled(acceptBtn, canAccept)

  const rejectBtn = document.createElement('button')
  rejectBtn.className = `${CLASS_PREFIX}-reject`
  rejectBtn.textContent = rejectLabel
  rejectBtn.addEventListener('click', handler('reject'))

  dom.appendChild(acceptBtn)
  dom.appendChild(rejectBtn)

  return dom
}
