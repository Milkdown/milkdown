import type { Node, NodeType, Schema } from '@milkdown/prose/model'
import type { EditorState } from '@milkdown/prose/state'

import { Fragment, Slice } from '@milkdown/prose/model'
import {
  AllSelection,
  Plugin,
  PluginKey,
  Selection,
} from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { crossesEnd } from './__internal__/crosses-end'
import { bodyTextblockOf, toBody } from './__internal__/to-body'
import { withMeta } from './__internal__/with-meta'
import { frontmatterSchema } from './schema'

const key = new PluginKey('MILKDOWN_FRONTMATTER_PASTE')

// The textblock for the lines of a frontmatter: the default block of the
// doc node. When that block is a container, such as a blockquote, it is
// the first textblock of the schema that takes text with no attributes
// and is not for code. ProseMirror then puts it into the container.
function textblockOf(schema: Schema): NodeType | undefined {
  const block = schema.topNodeType.contentMatch.defaultType
  if (block?.isTextblock) return block
  return Object.values(schema.nodes).find(
    (type) =>
      type.isTextblock &&
      !type.spec.code &&
      !type.hasRequiredAttrs() &&
      type.name !== 'frontmatter'
  )
}

// The blocks that take the place of a frontmatter. A code block keeps
// the text and gets the format as its language. Without a code block in
// the schema, each line becomes a block of the default type, such as a
// paragraph.
function replacementOf(node: Node, schema: Schema): Node[] {
  const text = node.textContent
  const codeBlock = schema.nodes.code_block
  if (codeBlock?.isTextblock) {
    const attrs = codeBlock.spec.attrs?.language
      ? { language: node.attrs.format }
      : null
    return [codeBlock.create(attrs, text ? schema.text(text) : null)]
  }
  const block = textblockOf(schema)
  if (!block) return []
  return text
    .split(/\r\n?|\n/)
    .map((line) => block.create(null, line ? schema.text(line) : null))
}

function withoutFrontmatter(
  content: Fragment,
  type: NodeType,
  keepFirst: boolean
): Fragment {
  const nodes: Node[] = []
  content.forEach((node, _offset, index) => {
    if (node.type !== type || (keepFirst && index === 0)) nodes.push(node)
    // No spread: a frontmatter can have more lines than a call takes
    // arguments.
    else for (const block of replacementOf(node, type.schema)) nodes.push(block)
  })
  return Fragment.from(nodes)
}

// Whether a paste replaces the whole document: the selection covers all
// of it, or the document is one empty paragraph.
//
// A selection from 0 to the end replaces the whole content of the doc
// node. A text selection replaces the textblocks at its ends, and
// ProseMirror keeps the nodes around them. So a text selection counts
// only when both ends are in textblocks that are children of the doc
// node. Else the frontmatter goes into a container, such as a list.
//
// A selection that starts in the text of a frontmatter is not taken: the
// paste goes into the frontmatter as text, as into a code block.
function replacesAll(state: EditorState, type: NodeType): boolean {
  const { doc, selection } = state
  const { from, to, $from, $to } = selection
  if (selection instanceof AllSelection) return true
  if (from === 0 && to === doc.content.size) return true

  // The other cases replace the first block of the doc node, so it must
  // be a textblock that is a child of the doc node.
  const first = doc.firstChild
  if (!first?.isTextblock || first.type === type) return false
  if (
    $from.depth === 1 &&
    $to.depth === 1 &&
    from <= Selection.atStart(doc).from &&
    to >= Selection.atEnd(doc).to
  )
    return true
  return (
    doc.childCount === 1 &&
    first.type === doc.type.contentMatch.defaultType &&
    first.content.size === 0
  )
}

/// This plugin keeps a pasted frontmatter out of the middle of the
/// document. The parser makes a frontmatter from pasted text that starts
/// with fences, and a copy from an editor can hold one. ProseMirror can
/// only fit such a node in the middle of the document by taking its text
/// out into a paragraph next to it.
///
/// So each frontmatter in a pasted or dropped slice becomes a code block,
/// with the format as the language and the same text. Without a code
/// block in the schema, each line of the text becomes a paragraph, or a
/// block of the default type of the doc node.
///
/// The frontmatter stays when the paste replaces the whole document and
/// the frontmatter is the first block of the slice, closed at its start:
///
/// - The selection covers all of the document, as after select-all. A
///   frontmatter in the document is then replaced too.
/// - The document is one empty paragraph.
///
/// A paste over a selection that starts in the text of the frontmatter
/// and ends in the body is two changes. The first one deletes the
/// selection, and `frontmatterBoundaryPlugin` keeps the two sides apart.
/// The second one pastes the content at the cursor, at the start of the
/// body, as a paste in the body. When the selection ends at the end of a
/// block of the body, the content goes into an empty block at the start
/// of the body. When the body cannot start with a textblock, as with
/// `frontmatter? blockquote+`, such a paste does nothing. Known limit: when the clipboard has HTML, the second
/// change reads the HTML, also for a paste as plain text. Without this, ProseMirror pastes plain
/// text into the frontmatter, as into a code block. The `handlePaste` of
/// this plugin runs before the one of `plugin-clipboard` in this case in
/// both orders of use, because that one gives way in a code node.
///
/// A dragged frontmatter becomes a code block wherever it is dropped.
///
/// A drop never keeps a frontmatter, because it goes to the place of the
/// mouse, not to the selection.
///
/// The plugin uses `transformPasted`. Both paths of `plugin-clipboard`
/// call it, and so does the paste of ProseMirror without that plugin.
export const frontmatterPastePlugin = $prose((ctx) => {
  const type = frontmatterSchema.type(ctx)
  // A drop calls `transformPasted` too. The drop handler of this plugin
  // runs just before the one of ProseMirror, in the same event.
  let dropping = false

  return new Plugin({
    key,
    props: {
      // A selection from the text of the frontmatter into the body. The
      // paste would go into the frontmatter as plain text, as into a code
      // block. So the selection is deleted first, and the content is
      // pasted at the cursor in the body.
      handlePaste: (view, event) => {
        if (!crossesEnd(view.state, type)) return false
        const data = event.clipboardData
        const html = data?.getData('text/html') ?? ''
        const text = data?.getData('text/plain') ?? ''
        if (!html && !text) return false

        // The body cannot start with a textblock, so no block can hold
        // the cursor after the delete. The paste stops with no change.
        if (!bodyTextblockOf(view.state.doc, type)) return true

        const tr = view.state.tr.deleteSelection()
        toBody(tr, type)
        view.dispatch(tr.scrollIntoView())
        // Another plugin refused the delete, as the streaming plugin
        // does during a stream. The paste stops here. A second paste
        // would come back to this handler with the same state.
        if (crossesEnd(view.state, type)) return true
        // The cursor is still in the text of the frontmatter, so the
        // content would go there. The paste stops after the delete.
        const { doc, selection } = view.state
        if (selection.$from.parent === doc.firstChild) return true
        return html ? view.pasteHTML(html, event) : view.pasteText(text, event)
      },
      handleDOMEvents: {
        drop: () => {
          dropping = true
          queueMicrotask(() => {
            dropping = false
          })
          return false
        },
      },
      transformPasted: (slice, view) => {
        let found = false
        slice.content.forEach((node) => {
          if (node.type === type) found = true
        })
        if (!found) return slice

        const keep =
          !dropping &&
          slice.openStart === 0 &&
          slice.content.firstChild?.type === type &&
          replacesAll(view.state, type)
        const content = withoutFrontmatter(slice.content, type, keep)
        return new Slice(content, slice.openStart, slice.openEnd)
      },
    },
  })
})

withMeta(frontmatterPastePlugin, {
  displayName: 'Prose<frontmatterPaste>',
  group: 'Frontmatter',
})
