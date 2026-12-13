import type { Node } from '@milkdown/prose/model'

import { paragraphSchema } from '@milkdown/preset-commonmark'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { $command } from '@milkdown/utils'

import type { MdxJsxAttributeNode, MdxPropValue } from './types'

import { withMeta } from './__internal__/with-meta'
import { defaultAttributesOf, mergeProps } from './attributes'
import { componentSpecOf, mdxComponentsConfig } from './config'
import { mdxJsxFlowSchema, mdxJsxTextSchema } from './schema'

/// The payload of `insertMdxJsxCommand`.
export interface InsertMdxJsxPayload {
  /// The name of the component. `null` for a fragment `<>`.
  name: string | null
  /// The attributes of the element. Without them the element gets the
  /// default values of the props of the component.
  attributes?: MdxJsxAttributeNode[]
  /// Whether the element goes in the line of text. Without it, a
  /// component with `content: 'inline'` does and any other does not.
  inline?: boolean
}

/// Insert a JSX element at the selection.
///
/// The component in `mdxComponentsConfig` says how: one with
/// `content: 'inline'` goes in the line of text, and any other goes
/// between blocks. A component with `content: 'block'` starts with an
/// empty paragraph that the cursor goes in. A name that is not in the
/// config is a component with blocks in it.
///
/// ```typescript
/// editor.action(callCommand(insertMdxJsxCommand.key, { name: 'Callout' }))
/// ```
export const insertMdxJsxCommand = $command(
  'InsertMdxJsx',
  (ctx) => (payload?: InsertMdxJsxPayload) => (state, dispatch) => {
    if (!payload) return false

    const { name } = payload
    const spec = componentSpecOf(ctx.get(mdxComponentsConfig.key), name)
    const content = spec?.content ?? 'block'
    const inline = payload.inline ?? content === 'inline'

    const attributes = payload.attributes ?? defaultAttributesOf(spec)

    let node: Node
    if (inline) {
      node = mdxJsxTextSchema.type(ctx).create({ name, attributes })
    } else {
      const children =
        content === 'none' ? undefined : paragraphSchema.type(ctx).create()
      node = mdxJsxFlowSchema.type(ctx).create({ name, attributes }, children)
    }

    // A parent such as a code block takes text and no other inline node.
    const { $from, $to } = state.selection
    if (
      inline &&
      !$from.parent.canReplaceWith($from.index(), $to.index(), node.type)
    )
      return false
    if (!dispatch) return true

    // An element between blocks does not take the marks of the text at
    // the cursor.
    const tr = state.tr.replaceSelectionWith(node, inline)
    // The cursor goes in the content of the element, where it has one.
    if (!inline && node.childCount > 0) {
      let pos = -1
      tr.doc.descendants((child, at) => {
        if (pos >= 0) return false
        if (child === node) pos = at
        return pos < 0
      })
      if (pos >= 0) tr.setSelection(TextSelection.create(tr.doc, pos + 2))
    }
    dispatch(tr.scrollIntoView())
    return true
  }
)

withMeta(insertMdxJsxCommand, {
  displayName: 'Command<insertMdxJsxCommand>',
  group: 'Mdx',
})

/// The payload of `updateMdxJsxAttributesCommand`.
export interface UpdateMdxJsxAttributesPayload {
  /// The attributes that replace the ones of the element.
  attributes?: MdxJsxAttributeNode[]
  /// The attributes to change. The others stay as they are. A value of
  /// `null` or `false` takes the attribute out.
  props?: Record<string, MdxPropValue | false | null | undefined>
  /// Where the element is in the document. Without it the command takes
  /// the element that is selected, or the closest one around the
  /// selection.
  pos?: number
}

/// Change the attributes of a JSX element.
///
/// ```typescript
/// editor.action(
///   callCommand(updateMdxJsxAttributesCommand.key, {
///     props: { type: 'warning', open: null },
///   })
/// )
/// ```
export const updateMdxJsxAttributesCommand = $command(
  'UpdateMdxJsxAttributes',
  (ctx) => (payload?: UpdateMdxJsxAttributesPayload) => (state, dispatch) => {
    if (!payload) return false

    const types = [mdxJsxFlowSchema.type(ctx), mdxJsxTextSchema.type(ctx)]
    const isJsx = (node: Node | null | undefined): node is Node =>
      !!node && types.includes(node.type)

    let pos: number | undefined
    const { selection, doc } = state
    if (payload.pos != null) {
      if (payload.pos < 0 || payload.pos > doc.content.size) return false
      if (isJsx(doc.nodeAt(payload.pos))) pos = payload.pos
    } else if (selection instanceof NodeSelection && isJsx(selection.node)) {
      pos = selection.from
    } else {
      const { $from } = selection
      for (let depth = $from.depth; depth > 0; depth--) {
        if (!isJsx($from.node(depth))) continue
        pos = $from.before(depth)
        break
      }
    }
    if (pos == null) return false

    const node = doc.nodeAt(pos)!
    const current = node.attrs.attributes as MdxJsxAttributeNode[]
    const replaced = payload.attributes ?? current
    const attributes = payload.props
      ? mergeProps(replaced, payload.props)
      : replaced
    if (!dispatch) return true

    const tr = state.tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      attributes,
    })
    // The step takes an element with no content as a new one, and the
    // selection of the old one would go to the text next to it.
    if (selection instanceof NodeSelection && selection.from === pos)
      tr.setSelection(NodeSelection.create(tr.doc, pos))
    dispatch(tr)
    return true
  }
)

withMeta(updateMdxJsxAttributesCommand, {
  displayName: 'Command<updateMdxJsxAttributesCommand>',
  group: 'Mdx',
})
