import type { EditorState } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { Awareness } from 'y-protocols/awareness'

import { collabServiceCtx, readPeerPosition } from '@milkdown/kit/plugin/collab'
import { streamingPluginKey } from '@milkdown/kit/plugin/streaming'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  yCursorPluginKey,
  ySyncPluginKey,
} from 'y-prosemirror'

import { aiIcon } from '../../icons'
import { withMeta } from '../../utils'
import { colorStyle, peerOf } from './user'

/// The awareness field of a stream that writes to the shared document. The
/// positions are relative positions of Yjs.
interface StreamingActivity {
  type: 'streaming'
  anchor: unknown
  head: unknown
}

const FIELD = 'activity'

const activityKey = new PluginKey<DecorationSet>('CREPE_COLLAB_ACTIVITY')

/// The range of the direct stream of this editor, or `null`. A review
/// stream does not change the document, and the peers must not see it.
function streamingRange(state: EditorState) {
  const stream = streamingPluginKey.getState(state)
  if (!stream?.active || stream.mode !== 'direct') return null
  return {
    from: stream.insertPos ?? 0,
    to:
      stream.insertPos == null ? state.doc.content.size : stream.insertEndPos!,
  }
}

function buildLabel(user: unknown): HTMLElement {
  const { name, color } = peerOf(user)
  const label = document.createElement('span')
  label.className = 'milkdown-collab-activity-label'
  label.contentEditable = 'false'
  label.setAttribute('style', colorStyle(color))
  const icon = document.createElement('span')
  icon.className = 'milkdown-collab-activity-icon'
  icon.innerHTML = aiIcon
  label.append(icon, name)
  return label
}

/// Show the streams of the peers. `sync` is the state of the sync plugin.
function buildDecorations(
  state: EditorState,
  sync: ReturnType<typeof ySyncPluginKey.getState>,
  awareness: Awareness | null
): DecorationSet {
  if (!awareness || !sync?.binding || sync.snapshot != null)
    return DecorationSet.empty
  const { doc } = state
  const decorations: Decoration[] = []

  awareness.getStates().forEach((peer, clientId) => {
    if (clientId === awareness.clientID) return
    const activity = peer[FIELD] as StreamingActivity | null | undefined
    if (activity?.type !== 'streaming') return
    const resolve = (value: unknown) => {
      const position = readPeerPosition(value, sync.doc)
      if (!position) return null
      return relativePositionToAbsolutePosition(
        sync.doc,
        sync.type,
        position,
        sync.binding.mapping
      )
    }
    let from: number | null
    let to: number | null
    try {
      from = resolve(activity.anchor)
      to = resolve(activity.head)
    } catch {
      // Another client wrote the positions.
      return
    }
    if (from == null || to == null) return
    const { name, color } = peerOf(peer.user)
    from = Math.min(from, doc.content.size)
    to = Math.min(Math.max(from, to), doc.content.size)
    if (from < to)
      decorations.push(
        Decoration.inline(from, to, {
          class: 'milkdown-collab-activity',
          style: colorStyle(color),
        })
      )
    decorations.push(
      Decoration.widget(to, () => buildLabel(peer.user), {
        // ProseMirror keeps the label while the key is the same.
        key: `activity-${clientId}-${color}-${name}`,
        side: 11,
      })
    )
  })
  return DecorationSet.create(doc, decorations)
}

/// Tell the peers about a stream of this editor that writes to the shared
/// document, and show the streams of the peers. The peers can edit during
/// the stream, and the stream writes over their edits in its range.
export const collabActivityPlugin = $prose((ctx) => {
  const currentAwareness = () => ctx.get(collabServiceCtx).awareness

  const publish = (view: EditorView, awareness: Awareness) => {
    const range = streamingRange(view.state)
    const sync = ySyncPluginKey.getState(view.state)
    const current = awareness.getLocalState()?.[FIELD]
    if (!range || !sync?.binding) {
      if (current) awareness.setLocalStateField(FIELD, null)
      return
    }
    const positionOf = (pos: number) =>
      absolutePositionToRelativePosition(
        pos,
        sync.type,
        sync.binding.mapping
      ) as unknown
    const activity: StreamingActivity = {
      type: 'streaming',
      anchor: positionOf(range.from),
      head: positionOf(range.to),
    }
    if (JSON.stringify(activity) !== JSON.stringify(current))
      awareness.setLocalStateField(FIELD, activity)
  }

  return new Plugin<DecorationSet>({
    key: activityKey,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, decorations, oldState, newState) => {
        // The cursor plugin of `y-prosemirror` dispatches for each change
        // of the awareness.
        if (
          tr.getMeta(yCursorPluginKey)?.awarenessUpdated ||
          tr.getMeta(ySyncPluginKey)?.isChangeOrigin
        )
          return buildDecorations(
            newState,
            ySyncPluginKey.getState(oldState),
            currentAwareness()
          )
        return decorations.map(tr.mapping, tr.doc)
      },
    },
    props: {
      // After a disconnect, nothing updates the marks.
      decorations: (state) =>
        ySyncPluginKey.getState(state)
          ? activityKey.getState(state)
          : DecorationSet.empty,
    },
    // ProseMirror makes the view again when the plugins change, also when
    // the service gets another awareness.
    view: (editorView) => {
      const awareness = currentAwareness()
      if (!awareness) return {}
      // The sync plugin writes the change of an update to the shared document
      // after this plugin sees the update. So the positions are read after
      // the update is complete.
      let isPending = false
      let isDestroyed = false
      const schedule = () => {
        if (isPending) return
        isPending = true
        queueMicrotask(() => {
          isPending = false
          if (!isDestroyed) publish(editorView, awareness)
        })
      }
      if (streamingRange(editorView.state)) schedule()
      return {
        update: (view, prevState) => {
          if (streamingRange(view.state) || streamingRange(prevState))
            schedule()
        },
        destroy: () => {
          isDestroyed = true
          if (awareness.getLocalState()?.[FIELD])
            awareness.setLocalStateField(FIELD, null)
        },
      }
    },
  })
})

withMeta(collabActivityPlugin, {
  displayName: 'Prose<collabActivity>',
  group: 'Collab',
})
