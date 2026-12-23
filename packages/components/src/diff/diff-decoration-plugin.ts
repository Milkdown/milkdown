import type { CommandManager } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { DiffState } from '@milkdown/plugin-diff'
import type { Node } from '@milkdown/prose/model'

import { commandsCtx } from '@milkdown/core'
import {
  acceptDiffRangeCmd,
  diffPluginKey,
  getPendingChanges,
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
// Each plugin instance makes its own review ids, so editors share no state.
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
      return { destroy: () => slice.off(setLabels) }
    },
  })
})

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
  changeKey: ChangeKey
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
  changeKey,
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
    newDoc,
    commands,
    isBlockLevel: true,
    change,
    acceptLabel,
    rejectLabel,
  })
  decorations.push(
    Decoration.widget(controlsPos, controls, {
      side: -1,
      key: changeKey('controls', true, change),
    })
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
  const customBlockTypes = new Set(config.customBlockTypes)
  const pending = getPendingChanges(diffState)
  const mergedChanges = mergeBlockChanges(
    pending,
    doc,
    diffState.newDoc,
    customBlockTypes
  )

  for (const change of mergedChanges) {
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
          changeKey,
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
      newDoc: diffState.newDoc,
      commands,
      isBlockLevel,
      change,
      acceptLabel: config.acceptLabel,
      rejectLabel: config.rejectLabel,
    })
    decorations.push(
      Decoration.widget(widgetPos, controls, {
        side: isBlockLevel ? -1 : 1,
        key: changeKey('controls', isBlockLevel, change),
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

interface ControlsWidgetOptions {
  newDoc: Node
  commands: CommandManager
  isBlockLevel: boolean
  change: MergedChange
  acceptLabel: string
  rejectLabel: string
}

function createControlsWidget({
  newDoc,
  commands,
  isBlockLevel,
  change,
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
    // A range-based command covers both a custom block and a split
    // cross-boundary change.
    const range = {
      newDoc,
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

  const acceptBtn = document.createElement('button')
  acceptBtn.className = `${CLASS_PREFIX}-accept`
  acceptBtn.textContent = acceptLabel
  acceptBtn.addEventListener('mousedown', keepInPlace)
  acceptBtn.addEventListener('click', handler('accept'))

  const rejectBtn = document.createElement('button')
  rejectBtn.className = `${CLASS_PREFIX}-reject`
  rejectBtn.textContent = rejectLabel
  rejectBtn.addEventListener('mousedown', keepInPlace)
  rejectBtn.addEventListener('click', handler('reject'))

  dom.appendChild(acceptBtn)
  dom.appendChild(rejectBtn)

  return dom
}
