import {
  cursor as cursorPlugin,
  dropIndicatorConfig,
} from '@milkdown/kit/plugin/cursor'
import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'
import { createVirtualCursor } from 'prosemirror-virtual-cursor'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig } from '../../core/slice'
import { withMeta } from '../../utils'
import { CrepeFeature } from '../index'

interface CursorConfig {
  color: string | false
  width: number
  virtual: boolean
}
export type CursorFeatureConfig = Partial<CursorConfig>

const isParagraphEndMark = (name: string): boolean =>
  name === 'strong' || name === 'emphasis' || name === 'strike_through'

const paragraphEndCursor = $prose(
  () =>
    new Plugin({
      props: {
        handleKeyDown(view, event) {
          const { key, altKey, ctrlKey, metaKey, shiftKey, isComposing } = event
          if (
            key !== 'ArrowRight' ||
            altKey ||
            ctrlKey ||
            metaKey ||
            shiftKey ||
            isComposing
          )
            return false

          const { selection, storedMarks } = view.state
          if (!(selection instanceof TextSelection) || !selection.$cursor)
            return false

          const { $cursor } = selection
          const { parent, parentOffset, nodeBefore } = $cursor
          if (
            parent.type.name !== 'paragraph' ||
            parentOffset !== parent.content.size ||
            !nodeBefore?.isText
          )
            return false

          const { node } = view.domAtPos($cursor.pos)
          const element = node instanceof Element ? node : node.parentElement
          if (element && getComputedStyle(element).direction === 'rtl')
            return false

          const marks = storedMarks ?? $cursor.marks()
          const remaining = marks.filter(
            (mark) =>
              !isParagraphEndMark(mark.type.name) ||
              !mark.isInSet(nodeBefore.marks)
          )
          if (
            remaining.length === marks.length ||
            !view.endOfTextblock('right')
          )
            return false

          // There is no text after the mark to place the caret in.
          // Set the marks for the next insertion at the same position.
          view.dispatch(view.state.tr.setStoredMarks(remaining))
          return true
        },
      },
    })
)

withMeta(paragraphEndCursor, {
  displayName: 'Prose<paragraphEndCursor>',
  group: 'Cursor',
})

export const cursor: DefineFeature<CursorFeatureConfig> = (editor, config) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Cursor))
    .config((ctx) => {
      ctx.update(dropIndicatorConfig.key, () => ({
        class: 'crepe-drop-cursor',
        width: config?.width ?? 4,
        color: config?.color ?? false,
      }))
    })
    .use(cursorPlugin)
    .use(paragraphEndCursor)

  if (config?.virtual === false) {
    return
  }

  // `inlineCode` and `link` are deliberately not inclusive, so that typing at
  // the end of a code span or a link leaves it. The virtual cursor handles
  // that boundary rather than being broken by it: it renders which side the
  // caret is on, and the arrow keys move between the two. So its warning about
  // these marks does not apply.
  const virtualCursor = createVirtualCursor({
    skipWarning: ['inlineCode', 'link'],
  })
  const virtualCursorPlugin = $prose(() => virtualCursor)
  withMeta(virtualCursorPlugin, {
    displayName: 'Prose<virtualCursor>',
    group: 'Cursor',
  })
  editor.use(virtualCursorPlugin)
}
