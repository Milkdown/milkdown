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

function unescapeAsciiPunctuation(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, '$1')
}

function findAngleOpenParen(text: string, closeAngle: number): number {
  let openAngle = -1
  for (let i = closeAngle - 1; i >= 0; i--) {
    const ch = text[i]!
    if (ch === '\n' || (ch === '>' && !isEscaped(text, i))) return -1
    if (ch === '<' && !isEscaped(text, i)) {
      openAngle = i
      break
    }
  }
  if (openAngle < 1) return -1

  let i = openAngle - 1
  while (i >= 0 && /[ \t]/.test(text[i]!)) i--
  return i >= 0 && text[i] === '(' && !isEscaped(text, i) ? i : -1
}

function parseImageDestinationAndTitle(
  rawInside: string
): { src: string; title: string } | null {
  const trimmed = rawInside.trim()
  if (!trimmed) return { src: '', title: '' }

  if (trimmed.startsWith('<')) {
    let close = -1
    for (let i = 1; i < trimmed.length; i++) {
      if (trimmed[i] === '\\') {
        i++
        continue
      }
      if (trimmed[i] === '>') {
        close = i
        break
      }
      if (trimmed[i] === '<' || trimmed[i] === '\n') return null
    }
    if (close < 1) return null
    const src = unescapeAsciiPunctuation(trimmed.slice(1, close))
    const afterDestination = trimmed.slice(close + 1)
    const rest = afterDestination.trim()
    if (!rest) return { src, title: '' }
    if (!/^\s/.test(afterDestination)) return null
    const titleMatch = /^"((?:\\.|[^"\\])*)"$/.exec(rest)
    if (!titleMatch) return null
    return { src, title: unescapeAsciiPunctuation(titleMatch[1]!) }
  }

  let srcPart = trimmed
  let title = ''
  if (trimmed.endsWith('"') && !isEscaped(trimmed, trimmed.length - 1)) {
    let openQuote = -1
    for (let i = trimmed.length - 2; i >= 0; i--) {
      if (trimmed[i] === '"' && !isEscaped(trimmed, i)) {
        openQuote = i
        break
      }
    }
    if (openQuote > 0 && /\s/.test(trimmed[openQuote - 1]!)) {
      srcPart = trimmed.slice(0, openQuote).trim()
      title = unescapeAsciiPunctuation(trimmed.slice(openQuote + 1, -1))
    }
  }

  if (!srcPart || /\s/.test(srcPart)) return null
  let depth = 0
  for (let i = 0; i < srcPart.length; i++) {
    if (srcPart[i] === '\\') {
      i++
      continue
    }
    if (srcPart[i] === '(') depth++
    else if (srcPart[i] === ')' && --depth < 0) return null
  }
  if (depth !== 0) return null
  return { src: unescapeAsciiPunctuation(srcPart), title }
}

function parseTrailingImage(
  text: string
): { index: number; alt: string; src: string; title: string } | null {
  if (isEscaped(text, text.length - 1)) return null

  // Skip an optional trailing `"title"` before scanning destination parentheses
  // so literal quotes inside a bare URL do not hide the opening `(`.
  let scanFrom = text.length - 2
  while (scanFrom >= 0 && /\s/.test(text[scanFrom]!)) scanFrom--
  if (scanFrom > 0 && text[scanFrom] === '"' && !isEscaped(text, scanFrom)) {
    for (let i = scanFrom - 1; i > 0; i--) {
      if (text[i] === '"' && !isEscaped(text, i)) {
        if (/\s/.test(text[i - 1]!)) scanFrom = i - 1
        break
      }
    }
  }

  let depth = 1
  let openParen = -1
  for (let i = scanFrom; i >= 0; i--) {
    const ch = text[i]!
    if (depth === 1 && ch === '>' && !isEscaped(text, i)) {
      const candidate = findAngleOpenParen(text, i)
      if (candidate >= 0) {
        openParen = candidate
        break
      }
    }
    if (ch === ')' && !isEscaped(text, i)) depth++
    else if (ch === '(' && !isEscaped(text, i) && --depth === 0) {
      openParen = i
      break
    }
  }
  if (
    openParen < 3 ||
    text[openParen - 1] !== ']' ||
    isEscaped(text, openParen - 1)
  )
    return null

  let bracketDepth = 0
  let openBracket = -1
  for (let i = openParen - 1; i >= 0; i--) {
    const ch = text[i]!
    if (ch === ']' && !isEscaped(text, i)) bracketDepth++
    else if (ch === '[' && !isEscaped(text, i) && --bracketDepth === 0) {
      openBracket = i
      break
    }
  }
  if (
    openBracket < 1 ||
    text[openBracket - 1] !== '!' ||
    isEscaped(text, openBracket - 1)
  )
    return null

  const dest = parseImageDestinationAndTitle(
    text.slice(openParen + 1, text.length - 1)
  )
  if (!dest) return null

  const alt = unescapeAsciiPunctuation(
    text.slice(openBracket + 1, openParen - 1)
  )
  return { index: openBracket - 1, alt, src: dest.src, title: dest.title }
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

        const parsed = parseTrailingImage(`${runText})`)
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
