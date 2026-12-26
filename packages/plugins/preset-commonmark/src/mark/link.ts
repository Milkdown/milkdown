import { expectDomTypeError } from '@milkdown/exception'
import { toggleMark } from '@milkdown/prose/commands'
import { TextSelection } from '@milkdown/prose/state'
import { $command, $markAttr, $markSchema } from '@milkdown/utils'

import { withMeta } from '../__internal__'
import { findLink } from './find-link'
import { sanitizeLinkHref } from './sanitize-href'

/// HTML attributes for the link mark.
export const linkAttr = $markAttr('link')

withMeta(linkAttr, {
  displayName: 'Attr<link>',
  group: 'Link',
})

/// Link mark schema.
export const linkSchema = $markSchema('link', (ctx) => ({
  attrs: {
    href: { validate: 'string' },
    title: { default: null, validate: 'string|null' },
  },
  // A link has a closed end. Text typed right after it stays outside it,
  // and that is also the only way to leave a link that ends a block.
  inclusive: false,
  parseDOM: [
    {
      tag: 'a[href]',
      getAttrs: (dom) => {
        if (!(dom instanceof HTMLElement)) throw expectDomTypeError(dom)

        return {
          href: dom.getAttribute('href'),
          title: dom.getAttribute('title'),
        }
      },
    },
  ],
  toDOM: (mark) => [
    'a',
    {
      ...ctx.get(linkAttr.key)(mark),
      ...mark.attrs,
      // Neutralize `javascript:`/`data:` and other unsafe schemes before
      // they become a real, clickable anchor (also covers `getHTML()`).
      href: sanitizeLinkHref(mark.attrs.href),
    },
  ],
  parseMarkdown: {
    match: (node) => node.type === 'link',
    runner: (state, node, markType) => {
      const url = node.url as string
      const title = node.title as string
      state.openMark(markType, { href: url, title })
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === 'link',
    runner: (state, mark) => {
      state.withMark(mark, 'link', undefined, {
        title: mark.attrs.title,
        url: mark.attrs.href,
      })
    },
  },
}))

withMeta(linkSchema.ctx, {
  displayName: 'MarkSchemaCtx<link>',
  group: 'Link',
})

withMeta(linkSchema.mark, {
  displayName: 'MarkSchema<link>',
  group: 'Link',
})

/// @internal
export interface UpdateLinkCommandPayload {
  href?: string
  title?: string
}
/// A command to toggle the link mark.
/// You can pass the `href` and `title` to the link.
export const toggleLinkCommand = $command(
  'ToggleLink',
  (ctx) =>
    (payload: UpdateLinkCommandPayload = {}) =>
      toggleMark(linkSchema.type(ctx), payload)
)

withMeta(toggleLinkCommand, {
  displayName: 'Command<toggleLinkCommand>',
  group: 'Link',
})

/// A command to update the link mark.
/// You can pass the `href` and `title` to update the link.
///
/// The command updates the whole link at the selection, also when the
/// link has more than one text node, for example a link with a bold part.
/// It finds the link as `findLink` does: a caret right before or right
/// after a link counts as in it.
export const updateLinkCommand = $command(
  'UpdateLink',
  (ctx) =>
    (payload: UpdateLinkCommandPayload = {}) =>
    (state, dispatch) => {
      const type = linkSchema.type(ctx)
      const link = findLink(state, type)
      if (!link) return false

      // Keep all attrs of the current mark, also attrs that an
      // extension of the schema adds.
      const current = type.isInSet(state.doc.nodeAt(link.from)?.marks ?? [])
      if (!current) return false
      const mark = type.create({ ...current.attrs, ...payload })
      if (!dispatch) return true

      const { tr } = state
      dispatch(
        tr
          .removeMark(link.from, link.to, type)
          .addMark(link.from, link.to, mark)
          .setSelection(new TextSelection(tr.selection.$anchor))
          .scrollIntoView()
      )

      return true
    }
)

withMeta(updateLinkCommand, {
  displayName: 'Command<updateLinkCommand>',
  group: 'Link',
})
