import { browser } from '@milkdown/prose'
import { NodeSelection, Plugin, PluginKey } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { showsContent } from './__internal__/shows-content'
import { withMeta } from './__internal__/with-meta'
import { mdxJsxFlowSchema, mdxJsxTextSchema } from './schema'

const key = new PluginKey('MILKDOWN_MDX_SELECT')

/// Selects a JSX element when it is clicked and its view shows no
/// content, such as `<Chart />` with a `render` that gives no
/// `contentDOM`.
///
/// The editor selects a clicked node on its own only when the node can
/// have no content. A JSX element can always have content in the
/// document, so without this the click puts the caret in the text next
/// to the element.
export const mdxSelectPlugin = $prose((ctx) => {
  const types = [mdxJsxFlowSchema.type(ctx), mdxJsxTextSchema.type(ctx)]

  return new Plugin({
    key,
    props: {
      handleClickOn: (view, _pos, node, nodePos, event, direct) => {
        if (!direct || !types.includes(node.type)) return false
        // With this key the editor selects the node that is clicked,
        // and then the one around it with each click after that.
        if (browser.mac ? event.metaKey : event.ctrlKey) return false
        // With Shift the click makes the selection go as far as the
        // place that is clicked.
        if (event.shiftKey) return false
        if (showsContent(view, nodePos)) return false
        if (!NodeSelection.isSelectable(node)) return false

        view.dispatch(
          view.state.tr.setSelection(
            NodeSelection.create(view.state.doc, nodePos)
          )
        )
        return true
      },
    },
  })
})

withMeta(mdxSelectPlugin, {
  displayName: 'Prose<mdxSelect>',
  group: 'Mdx',
})
