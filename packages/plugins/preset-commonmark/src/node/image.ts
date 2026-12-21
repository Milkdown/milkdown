import type { Ctx } from '@milkdown/ctx'

import { remarkCtx } from '@milkdown/core'
import { expectDomTypeError } from '@milkdown/exception'
import { findSelectedNodeOfType } from '@milkdown/prose'
import { InputRule } from '@milkdown/prose/inputrules'
import { $command, $inputRule, $nodeAttr, $nodeSchema } from '@milkdown/utils'

import { withMeta } from '../__internal__'

/// HTML attributes for image node.
export const imageAttr = $nodeAttr('image')

withMeta(imageAttr, {
  displayName: 'Attr<image>',
  group: 'Image',
})

/// Schema for image node.
export const imageSchema = $nodeSchema('image', (ctx) => {
  return {
    inline: true,
    group: 'inline',
    selectable: true,
    draggable: true,
    marks: '',
    atom: true,
    defining: true,
    isolating: true,
    attrs: {
      src: { default: '', validate: 'string' },
      alt: { default: '', validate: 'string' },
      title: { default: '', validate: 'string' },
    },
    parseDOM: [
      {
        tag: 'img[src]',
        getAttrs: (dom) => {
          if (!(dom instanceof HTMLElement)) throw expectDomTypeError(dom)

          return {
            src: dom.getAttribute('src') || '',
            alt: dom.getAttribute('alt') || '',
            title: dom.getAttribute('title') || dom.getAttribute('alt') || '',
          }
        },
      },
    ],
    toDOM: (node) => {
      return ['img', { ...ctx.get(imageAttr.key)(node), ...node.attrs }]
    },
    parseMarkdown: {
      match: ({ type }) => type === 'image',
      runner: (state, node, type) => {
        const url = node.url as string
        // mdast gives null for an alt or a title that the markdown omits.
        // Both attributes are strings, and prosemirror-model validates every
        // attribute in NodeType.create from version 1.25.12.
        const alt = (node.alt as string | null) ?? ''
        const title = (node.title as string | null) ?? ''
        state.addNode(type, {
          src: url,
          alt,
          title,
        })
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === 'image',
      runner: (state, node) => {
        state.addNode('image', undefined, undefined, {
          title: node.attrs.title,
          url: node.attrs.src,
          alt: node.attrs.alt,
        })
      },
    },
  }
})

withMeta(imageSchema.node, {
  displayName: 'NodeSchema<image>',
  group: 'Image',
})

withMeta(imageSchema.ctx, {
  displayName: 'NodeSchemaCtx<image>',
  group: 'Image',
})

/// @internal
export interface UpdateImageCommandPayload {
  src?: string
  title?: string
  alt?: string
}

/// This command will insert a image node.
/// You can pass a payload to set `src`, `alt` and `title` for the image node.
export const insertImageCommand = $command(
  'InsertImage',
  (ctx) =>
    (payload: UpdateImageCommandPayload = {}) =>
    (state, dispatch) => {
      if (!dispatch) return true

      const { src = '', alt = '', title = '' } = payload

      const node = imageSchema.type(ctx).create({ src, alt, title })
      if (!node) return true

      dispatch(state.tr.replaceSelectionWith(node).scrollIntoView())
      return true
    }
)

withMeta(insertImageCommand, {
  displayName: 'Command<insertImageCommand>',
  group: 'Image',
})

/// This command updates the selected image node. Pass a payload to
/// update the `src`, the `alt` and the `title` of the node.
export const updateImageCommand = $command(
  'UpdateImage',
  (ctx) =>
    (payload: UpdateImageCommandPayload = {}) =>
    (state, dispatch) => {
      const nodeWithPos = findSelectedNodeOfType(
        state.selection,
        imageSchema.type(ctx)
      )
      if (!nodeWithPos) return false

      const { node, pos } = nodeWithPos

      const newAttrs = { ...node.attrs }
      const { src, alt, title } = payload
      if (src !== undefined) newAttrs.src = src
      if (alt !== undefined) newAttrs.alt = alt
      if (title !== undefined) newAttrs.title = title

      dispatch?.(
        state.tr.setNodeMarkup(pos, undefined, newAttrs).scrollIntoView()
      )
      return true
    }
)

withMeta(updateImageCommand, {
  displayName: 'Command<updateImageCommand>',
  group: 'Image',
})

function isEscaped(text: string, pos: number): boolean {
  let slashes = 0
  for (let i = pos - 1; i >= 0 && text[i] === '\\'; i--) slashes++
  return slashes % 2 === 1
}

// Each candidate is parsed from its `![` to the end of the text, so the cost
// grows with the number of candidates. Limit the candidates to keep typing `)`
// fast in a paragraph that contains many `![`.
const MAX_IMAGE_CANDIDATES = 10

function parseTrailingImage(
  ctx: Ctx,
  text: string
): { index: number; alt: string; src: string; title: string } | null {
  if (isEscaped(text, text.length - 1)) return null
  const sep = text.lastIndexOf('](')
  if (sep < 2) return null

  const remark = ctx.get(remarkCtx)
  let attempts = 0
  for (
    let i = text.lastIndexOf('![', sep - 2);
    i >= 0 && attempts < MAX_IMAGE_CANDIDATES;
    i = i > 0 ? text.lastIndexOf('![', i - 1) : -1
  ) {
    if (isEscaped(text, i)) continue
    attempts++

    const candidate = text.slice(i)
    let root: ReturnType<typeof remark.parse>
    try {
      root = remark.parse(candidate)
    } catch {
      continue
    }
    if (root.children.length !== 1) continue

    const paragraph = root.children[0]
    if (paragraph?.type !== 'paragraph' || paragraph.children.length !== 1)
      continue

    const image = paragraph.children[0]
    if (
      image?.type !== 'image' ||
      image.position?.end.offset !== candidate.length
    )
      continue

    return {
      index: i,
      src: image.url,
      alt: image.alt ?? '',
      title: image.title ?? '',
    }
  }

  return null
}

/// This input rule will insert a image node.
/// You can input `![alt](src "title")` to insert a image node.
/// The `title` is optional.
export const insertImageInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      /\)$/,
      (state, _match, start, end) => {
        if (
          start < 0 ||
          start > end ||
          end > state.doc.content.size ||
          start > state.selection.from
        )
          return null

        const $start = state.doc.resolve(start)
        const blockStart = $start.start()
        const targetOffset = $start.parentOffset

        // Collect only the trailing contiguous run of text nodes before `start`
        // so string indices map 1:1 to document positions even when non-leaf
        // inline nodes precede the image.
        let runStart = blockStart
        let runText = ''
        $start.parent.forEach((child, offset) => {
          if (offset >= targetOffset) return
          if (!child.isText) {
            runStart = blockStart + offset + child.nodeSize
            runText = ''
            return
          }
          const text = child.text ?? ''
          runText += text.slice(0, Math.min(text.length, targetOffset - offset))
        })

        const parsed = parseTrailingImage(ctx, `${runText})`)
        if (!parsed) return null

        const matchStart = runStart + parsed.index
        let hasCodeMark = false
        state.doc.nodesBetween(matchStart, start, (node) => {
          if (node.isInline && node.marks.some((mark) => mark.type.spec.code))
            hasCodeMark = true
          return !hasCodeMark
        })
        if (hasCodeMark) return null

        return state.tr.replaceWith(
          matchStart,
          end,
          imageSchema.type(ctx).create({
            src: parsed.src,
            alt: parsed.alt,
            title: parsed.title,
          })
        )
      },
      { inCodeMark: false }
    )
)

withMeta(insertImageInputRule, {
  displayName: 'InputRule<insertImageInputRule>',
  group: 'Image',
})
