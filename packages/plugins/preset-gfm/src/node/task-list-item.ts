import { expectDomTypeError } from '@milkdown/exception'
import { listItemSchema } from '@milkdown/preset-commonmark'
import { InputRule } from '@milkdown/prose/inputrules'
import { $inputRule } from '@milkdown/utils'

import { withMeta } from '../__internal__'

/// This schema extends the [list item](/preset-commonmark#list-item)
/// schema and adds task list support to it.
export const extendListItemSchemaForTask = listItemSchema.extendSchema(
  (prev) => {
    return (ctx) => {
      const baseSchema = prev(ctx)
      return {
        ...baseSchema,
        attrs: {
          ...baseSchema.attrs,
          checked: {
            default: null,
            validate: 'boolean|null',
          },
        },
        parseDOM: [
          {
            tag: 'li[data-item-type="task"]',
            getAttrs: (dom) => {
              if (!(dom instanceof HTMLElement)) throw expectDomTypeError(dom)

              return {
                label: dom.dataset.label,
                listType: dom.dataset.listType,
                spread: dom.dataset.spread === 'true',
                checked: dom.dataset.checked
                  ? dom.dataset.checked === 'true'
                  : null,
              }
            },
          },
          ...(baseSchema?.parseDOM || []),
        ],
        toDOM: (node) => {
          if (baseSchema.toDOM && node.attrs.checked == null)
            return baseSchema.toDOM(node)

          return [
            'li',
            {
              'data-item-type': 'task',
              'data-label': node.attrs.label,
              'data-list-type': node.attrs.listType,
              'data-spread': node.attrs.spread,
              'data-checked': node.attrs.checked,
            },
            0,
          ]
        },
        parseMarkdown: {
          match: ({ type }) => type === 'listItem',
          runner: (state, node, type) => {
            if (node.checked == null) {
              baseSchema.parseMarkdown.runner(state, node, type)
              return
            }

            const label = node.label != null ? `${node.label}.` : '•'
            const checked = node.checked != null ? Boolean(node.checked) : null
            const listType = node.label != null ? 'ordered' : 'bullet'
            const spread = node.spread ?? true

            state.openNode(type, { label, listType, spread, checked })
            state.next(node.children)
            state.closeNode()
          },
        },
        toMarkdown: {
          match: (node) => node.type.name === 'list_item',
          runner: (state, node) => {
            if (node.attrs.checked == null) {
              baseSchema.toMarkdown.runner(state, node)
              return
            }

            const label = node.attrs.label
            const listType = node.attrs.listType
            const spread = node.attrs.spread
            const checked = node.attrs.checked

            state.openNode('listItem', undefined, {
              label,
              listType,
              spread,
              checked,
            })
            state.next(node.content)
            // remark-gfm writes the checkbox only in front of a
            // paragraph. Without the empty-line placeholder, an empty
            // first paragraph writes no node. Put an empty one back, so
            // that the item keeps its checkbox.
            const item = state.top()
            if (
              item &&
              node.firstChild?.type.name === 'paragraph' &&
              item.children?.[0]?.type !== 'paragraph'
            ) {
              item.children = [
                { type: 'paragraph', children: [] },
                ...(item.children ?? []),
              ]
            }
            state.closeNode()
          },
        },
      }
    }
  }
)

withMeta(extendListItemSchemaForTask.node, {
  displayName: 'NodeSchema<taskListItem>',
  group: 'ListItem',
})

withMeta(extendListItemSchemaForTask.ctx, {
  displayName: 'NodeSchemaCtx<taskListItem>',
  group: 'ListItem',
})

/// An input rule that wraps a block in a task list node. Type `[ ] ` or
/// `[x] ` to wrap the block and set its checked status.
export const wrapInTaskListInputRule = $inputRule(() => {
  return new InputRule(
    /^\[(?<checked>\s|[xX])\]\s$/,
    (state, match, start, end) => {
      const pos = state.doc.resolve(start)
      let depth = 0
      let node = pos.node(depth)
      while (node && node.type.name !== 'list_item') {
        depth--
        node = pos.node(depth)
      }

      if (!node || node.attrs.checked != null) return null

      const checked = match.groups?.checked?.toLowerCase() === 'x'

      const finPos = pos.before(depth)
      const tr = state.tr

      tr.deleteRange(start, end).setNodeMarkup(finPos, undefined, {
        ...node.attrs,
        checked,
      })

      return tr
    }
  )
})

withMeta(wrapInTaskListInputRule, {
  displayName: 'InputRule<wrapInTaskListInputRule>',
  group: 'ListItem',
})
