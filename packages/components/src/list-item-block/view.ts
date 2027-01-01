import type { Node, NodeType } from '@milkdown/prose/model'
import type { Selection } from '@milkdown/prose/state'
import type {
  Decoration,
  EditorView,
  NodeViewConstructor,
} from '@milkdown/prose/view'

import { getListItemLabel, listItemSchema } from '@milkdown/preset-commonmark'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose, $view } from '@milkdown/utils'
import { computed, createApp, ref, watchEffect } from 'vue'

import { withMeta } from '../__internal__/meta'
import { ListItem } from './component'
import { listItemBlockConfig } from './config'

const pointerSelectionKey = new PluginKey<Selection | null>(
  'milkdown-list-item-pointer-selection'
)

export const listItemPointerSelection = $prose(
  () =>
    new Plugin<Selection | null>({
      key: pointerSelectionKey,
      state: {
        init: () => null,
        apply(tr, previous) {
          if (tr.selectionSet) {
            return tr.getMeta('pointer') ? tr.selection : null
          }
          return tr.docChanged ? null : previous
        },
      },
    })
)

// Each list item restores the selection that it saw at mount, one frame later.
// One dispatch per item runs every plugin once per item, so the cost grows
// with the square of the document size. Only the last restore decides the
// final selection. Thus each view keeps its captures in mount order and
// dispatches once, with the latest capture.
// A capture applies only to the document it was taken from. Text typed within
// the frame changes the document, and a restore would put the caret before it.
// A document change cancels the restore. An unmarked selection change can
// come from the browser moving the caret after mount, so keep the capture.
const pendingRestores = new WeakMap<EditorView, Map<HTMLElement, Selection>>()

function scheduleRestore(
  view: EditorView,
  item: HTMLElement,
  selection: Selection
) {
  let captures = pendingRestores.get(view)
  if (!captures) {
    const frameCaptures = new Map<HTMLElement, Selection>()
    captures = frameCaptures
    pendingRestores.set(view, frameCaptures)
    requestAnimationFrame(() => {
      pendingRestores.delete(view)
      if (view.isDestroyed) return
      const { state } = view
      let last: Selection | undefined
      for (const entry of frameCaptures.values()) last = entry
      if (!last || last.$anchor.doc !== state.doc) return
      const keepPointerSelection =
        last !== state.selection &&
        pointerSelectionKey.getState(state) === state.selection
      if (!keepPointerSelection) view.dispatch(state.tr.setSelection(last))
    })
  }
  // All captures in the map share one document. A capture from a newer
  // document makes the older ones useless, so drop them now. Otherwise a
  // background tab, where frames do not run, keeps every old document alive.
  const first = captures.values().next().value
  if (first && first.$anchor.doc !== selection.$anchor.doc) captures.clear()
  // A re-mount moves the item to the end, because its capture is the newest.
  captures.delete(item)
  captures.set(item, selection)
}

// Collects the depth of each list item in a document, by position. A
// top-level item has depth 1. Each list item that contains the item adds one
// level. Other wrappers, such as a blockquote, do not add a level.
function collectDepths(doc: Node, type: NodeType) {
  const depths = new Map<number, number>()
  const visit = (parent: Node, start: number, depth: number) => {
    parent.forEach((child, offset) => {
      // List items cannot be inside a textblock.
      if (child.inlineContent || child.isLeaf) return
      const pos = start + offset
      const childDepth = child.type === type ? depth + 1 : depth
      if (child.type === type) depths.set(pos, childDepth)
      visit(child, pos + 1, childDepth)
    })
  }
  visit(doc, 0, 0)
  return depths
}

// Returns a lookup for the depth of the list item at a position.
// Resolving each item's position would scan the siblings at every level, so
// the items of a wide list would cost quadratic time. One pass over the
// document fills a map instead. The maps are keyed weakly by document, so a
// document that is no longer used is not kept alive by its map. The view
// plugin keeps the constructor of the last editor after that editor closes.
// Each editor creates its own lookup.
function createDepthLookup(type: NodeType) {
  const cache = new WeakMap<Node, Map<number, number>>()
  return (doc: Node, pos: number | undefined) => {
    if (pos == null) return 1
    let depths = cache.get(doc)
    if (!depths) {
      depths = collectDepths(doc, type)
      cache.set(doc, depths)
    }
    return depths.get(pos) ?? 1
  }
}

export const listItemBlockView = $view(
  listItemSchema.node,
  (ctx): NodeViewConstructor => {
    const getDepth = createDepthLookup(listItemSchema.type(ctx))
    return (initialNode, view, getPos, initialDecorations) => {
      const dom = document.createElement('div')
      dom.className = 'milkdown-list-item-block'
      dom.setAttribute('role', 'listitem')

      const contentDOM = document.createElement('div')
      contentDOM.setAttribute('data-content-dom', 'true')
      contentDOM.classList.add('content-dom')

      const label = ref('')
      const checked = ref(initialNode.attrs.checked)
      const listType = ref('')
      const readonly = ref(!view.editable)
      // The place of the item gives the label and the type, so they are not
      // in the node.
      const bindLabel = (decorations: readonly Decoration[]) => {
        const orderedLabel = getListItemLabel(decorations)
        listType.value = orderedLabel == null ? 'bullet' : 'ordered'
        label.value = orderedLabel ?? '•'
      }
      bindLabel(initialDecorations)
      const config = ctx.get(listItemBlockConfig.key)
      const selected = ref(false)
      // Computed on first read and then cached, because most renderers never
      // read the depth. The cache is not invalidated: with the commonmark and
      // gfm schemas, an item cannot change level without getting a new view.
      // A custom schema that lets a list item be replaced by another node with
      // the same content can make ProseMirror move the children's views over,
      // and they then keep their old depth.
      const depth = computed(() => getDepth(view.state.doc, getPos()))
      const setAttr = (attr: string, value: unknown) => {
        if (!view.editable) return
        const pos = getPos()
        if (pos == null) return

        if (!view.hasFocus()) view.focus()

        view.dispatch(view.state.tr.setNodeAttribute(pos, attr, value))
      }
      const disposeSelectedWatcher = watchEffect(() => {
        const isSelected = selected.value
        if (isSelected) {
          dom.classList.add('selected')
        } else {
          dom.classList.remove('selected')
        }
      })
      let mountedDiv: HTMLElement | null = null
      const onMount = (div: HTMLElement) => {
        // Vue invokes function refs on every patch, not only on mount.
        // Re-running this would dispatch a text selection over whatever is
        // currently selected, clobbering the node selection created by the
        // block handle.
        if (div === mountedDiv) return
        mountedDiv = div

        const { selection } = view.state
        div.appendChild(contentDOM)
        // put the cursor to the new created list item
        scheduleRestore(view, dom, selection)
      }

      const app = createApp(ListItem, {
        label,
        checked,
        listType,
        readonly,
        config,
        selected,
        depth,
        setAttr,
        onMount,
        // The outer element is the list item for assistive technology. The
        // inner li stays, because the CSS of themes and users selects it.
        role: 'none',
      })
      app.mount(dom)
      const bindAttrs = (node: Node) => {
        checked.value = node.attrs.checked
        readonly.value = !view.editable
      }

      let node = initialNode
      return {
        dom,
        contentDOM,
        update: (updatedNode, decorations) => {
          if (updatedNode.type !== initialNode.type) return false

          // The label can change while the node stays the same.
          bindLabel(decorations)

          if (
            updatedNode.sameMarkup(node) &&
            updatedNode.content.eq(node.content)
          )
            return true

          node = updatedNode
          bindAttrs(updatedNode)
          return true
        },
        ignoreMutation: (mutation) => {
          if (!dom || !contentDOM) return true

          if ((mutation.type as unknown) === 'selection') return false

          if (contentDOM === mutation.target && mutation.type === 'attributes')
            return true

          if (contentDOM.contains(mutation.target)) return false

          return true
        },
        selectNode: () => {
          selected.value = true
        },
        deselectNode: () => {
          selected.value = false
        },
        destroy: () => {
          pendingRestores.get(view)?.delete(dom)
          disposeSelectedWatcher()
          app.unmount()
          dom.remove()
          contentDOM.remove()
        },
      }
    }
  }
)

withMeta(listItemBlockView, {
  displayName: 'NodeView<list-item-block>',
  group: 'ListItemBlock',
})

withMeta(listItemPointerSelection, {
  target: 'list-item-pointer-selection',
  group: 'ListItemBlock',
})
