import type { EditorView } from '@milkdown/prose/view'

import {
  editorViewOptionsCtx,
  parserCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import { isTextOnlySlice } from '@milkdown/prose'
import {
  DOMParser,
  DOMSerializer,
  Fragment,
  type Node as ProsemirrorNode,
  type Schema,
  Slice,
} from '@milkdown/prose/model'
import { Plugin, PluginKey, TextSelection } from '@milkdown/prose/state'
import { $prose } from '@milkdown/utils'

import { isPureText } from './__internal__/is-pure-text'
import { withMeta } from './__internal__/with-meta'

// The language modes of VSCode whose text is not code.
function isProseLanguage(language: string | null) {
  return language === 'markdown' || language === 'plaintext'
}

// VSCode describes a copied selection in `vscode-editor-data`. Another app
// can write anything there, so data that does not parse is ignored.
function readVSCodeLanguage(clipboardData: DataTransfer): string | null {
  const data = clipboardData.getData('vscode-editor-data')
  if (!data) return null

  try {
    const mode: unknown = JSON.parse(data)?.mode
    return typeof mode === 'string' && mode.length > 0 ? mode : null
  } catch {
    return null
  }
}

// Close an end of a Slice that was parsed from markdown when the block at
// that end is a textblock other than a paragraph, such as a code block or
// a heading. An open end joins the block to the text around the caret, and
// the block then loses its type: a fenced code block becomes text in the
// paragraph. A paragraph at an end stays open, so that pasted text joins
// the text at the caret.
//
// A schema can give the paragraph another name. The default block of the
// document is then taken as the paragraph. When that is no textblock
// either, the Slice stays as it is.
function closeTypedEnds(slice: Slice, schema: Schema): Slice {
  const paragraph =
    schema.nodes.paragraph ?? schema.topNodeType.contentMatch.defaultType
  if (!paragraph?.isTextblock) return slice

  const { content } = slice
  const keepsType = (node: ProsemirrorNode | null) =>
    Boolean(node?.isTextblock) && node?.type !== paragraph
  const openStart = keepsType(content.firstChild) ? 0 : slice.openStart
  const openEnd = keepsType(content.lastChild) ? 0 : slice.openEnd
  if (openStart === slice.openStart && openEnd === slice.openEnd) return slice
  return new Slice(content, openStart, openEnd)
}

// True when a copied slice ends in a real empty paragraph rather than a
// truncated start of a nonempty block or the document tail.
function keepsTrailingEmpty(slice: Slice, view?: EditorView): boolean {
  const last = slice.content.lastChild
  if (!last || last.type.name !== 'paragraph' || last.content.size !== 0)
    return false
  if (view && view.state.selection.content().eq(slice)) {
    const { from, to } = view.state.selection
    const { doc } = view.state
    if (from >= to || (from === 0 && to === doc.content.size)) return false
    const $to = doc.resolve(to)
    if ($to.depth === 0) return true
    return $to.parent.type.name === 'paragraph' && $to.parent.content.size === 0
  }
  return slice.openEnd === 0
}

function dispatchPasteSlice(view: EditorView, slice: Slice): boolean {
  const node = isTextOnlySlice(slice)
  if (node) {
    view.dispatch(view.state.tr.replaceSelectionWith(node, true))
    return true
  }

  try {
    view.dispatch(view.state.tr.replaceSelection(slice))
    return true
  } catch {
    return false
  }
}

/// The prosemirror plugin for clipboard.
export const clipboard = $prose((ctx) => {
  const schema = ctx.get(schemaCtx)

  // Set editable props for https://github.com/Milkdown/milkdown/issues/190
  ctx.update(editorViewOptionsCtx, (prev) => ({
    ...prev,
    editable: prev.editable ?? (() => true),
    transformPastedHTML: (html: string, view: EditorView) => {
      const prevTransform = prev.transformPastedHTML
      if (prevTransform) html = prevTransform(html, view)

      // Google Docs wraps pasted content in a `<b>` element that carries
      // `font-weight:normal` and a `docs-internal-guid` id. That wrapper
      // makes the ProseMirror parser fail on several tables. Strip it to
      // lift the block content to the top level.
      if (html.includes('docs-internal-guid')) {
        html = html.replace(
          /<b[^>]*id="docs-internal-guid[^"]*"[^>]*>([\s\S]*)<\/b>/,
          '$1'
        )
        // Google Docs also wraps each table in a `<div dir="ltr">`, and
        // that wrapper disturbs `parseSlice` on several tables. Unwrap
        // it too.
        html = html.replace(/<div[^>]*>(<table[\s\S]*?<\/table>)<\/div>/g, '$1')
      }
      return html
    },
  }))

  const key = new PluginKey('MILKDOWN_CLIPBOARD')
  const plugin = new Plugin({
    key,
    props: {
      handlePaste: (view, event, preProcessedSlice) => {
        const parser = ctx.get(parserCtx)
        const editable = view.props.editable?.(view.state)
        const { clipboardData } = event
        if (!editable || !clipboardData) return false

        const currentNode = view.state.selection.$from.node()
        if (currentNode.type.spec.code) return false

        const text = clipboardData.getData('text/plain')

        // Text copied from VSCode in a programming language becomes a code
        // block. Markdown and plain text are prose, and are parsed as
        // markdown. The HTML next to them is only syntax highlighting.
        const language = readVSCodeLanguage(clipboardData)
        const isProse = isProseLanguage(language)
        const codeBlock = schema.nodes.code_block
        const paragraph = schema.nodes.paragraph
        // A schema can be without the code block. The code is then pasted
        // as it is, one paragraph for each line: it is not markdown, so
        // a `#` or a `*` in it is no syntax. The first line joins the
        // block at the caret.
        if (text && language && !isProse && !codeBlock && paragraph) {
          const lines = text.split(/\r\n?|\n/)
          const paragraphs = lines.map((line) =>
            paragraph.create(null, line ? schema.text(line) : null)
          )
          return dispatchPasteSlice(
            view,
            new Slice(Fragment.from(paragraphs), 1, 1)
          )
        }
        if (text && language && !isProse && codeBlock) {
          const { tr } = view.state

          tr.replaceSelectionWith(codeBlock.create({ language }))
            .setSelection(
              TextSelection.near(
                tr.doc.resolve(Math.max(0, tr.selection.from - 2))
              )
            )
            .insertText(text.replace(/\r\n?/g, '\n'))

          view.dispatch(tr)
          return true
        }

        const html = isProse ? '' : clipboardData.getData('text/html')
        if (html.length === 0 && text.length === 0) return false

        // Present HTML brings a pre-processed Slice from ProseMirror.
        // `parseFromClipboard` already ran `transformPastedHTML`, which
        // strips the Google Docs wrapper, and `transformPasted`, which
        // runs a paste rule such as the table header fix. That Slice
        // beats a fresh parse here.
        if (html.length > 0 && preProcessedSlice) {
          return dispatchPasteSlice(view, preProcessedSlice)
        }

        // A Slice that is made here did not go through `transformPasted`,
        // so the paste rules get it now.
        const transformPasted = (slice: Slice, plain: boolean) => {
          view.someProp('transformPasted', (transform) => {
            slice = transform(slice, view, plain)
          })
          return slice
        }

        const domParser = DOMParser.fromSchema(schema)
        if (html.length === 0) {
          const doc = parser(text)
          if (!doc || typeof doc === 'string') return false

          // The markdown gives full blocks, so the paste rules get a
          // Slice that is not open. The DOM parser opens it after that,
          // and the ends with a typed block are closed again.
          const pasted = transformPasted(new Slice(doc.content, 0, 0), true)
          const dom = DOMSerializer.fromSchema(schema).serializeFragment(
            pasted.content
          )
          return dispatchPasteSlice(
            view,
            closeTypedEnds(domParser.parseSlice(dom), schema)
          )
        }

        const template = document.createElement('template')
        template.innerHTML = html
        const dom = template.content.cloneNode(true)
        template.remove()

        return dispatchPasteSlice(
          view,
          transformPasted(domParser.parseSlice(dom), false)
        )
      },
      clipboardTextSerializer: (slice, view) => {
        const serializer = ctx.get(serializerCtx)
        const isText = isPureText(slice.content.toJSON())
        if (isText)
          return (slice.content as unknown as ProsemirrorNode).textBetween(
            0,
            slice.content.size,
            '\n\n'
          )

        const isInlineFragment = Boolean(slice.content.firstChild?.isInline)
        const isOpenTextblock =
          slice.openStart > 0 &&
          slice.openEnd > 0 &&
          slice.content.childCount === 1 &&
          Boolean(slice.content.firstChild?.isTextblock)
        const paragraph = schema.nodes.paragraph
        const content =
          isInlineFragment && paragraph
            ? paragraph.create(undefined, slice.content)
            : slice.content
        const doc = schema.topNodeType.createAndFill(undefined, content)
        if (!doc) return ''
        const keepTrailingEmpty =
          !isInlineFragment &&
          !isOpenTextblock &&
          keepsTrailingEmpty(slice, view)
        const value = serializer(doc, { keepTrailingEmpty })
        return isInlineFragment || isOpenTextblock
          ? value.replace(/\n$/, '')
          : value
      },
    },
  })

  return plugin
})

withMeta(clipboard, { displayName: 'Prose<clipboard>' })
