import type { Node, NodeType, TagParseRule } from '@milkdown/prose/model'
import type { MarkdownNode, SerializerState } from '@milkdown/transformer'

import { trimTrailingBreaks } from '@milkdown/preset-commonmark'
import { tableNodes } from '@milkdown/prose/tables'
import { $nodeSchema } from '@milkdown/utils'

import { withMeta } from '../../__internal__'

/// A cell holds exactly one paragraph. See `cellContent` below. An mdast
/// tableCell holds phrasing content directly. Serializing the inline
/// content of the paragraph keeps the paragraph serializer and its
/// empty-line placeholder out of a table cell. The parse runners mirror
/// this and wrap the flat cell content in a paragraph.
///
/// As in a paragraph, `trimTrailingBreaks` drops the breaks at the end of
/// the cell, and the blank text after them. mdast renders a break as a
/// space inside a cell, which the next parse trims, so keeping it makes
/// consecutive saves diverge.
/// Cells that are not a single paragraph (schema-invalid but loadable
/// from JSON documents) are serialized as-is instead of losing children.
function serializeCellContent(state: SerializerState, node: Node) {
  const paragraph = node.content.firstChild
  if (node.childCount !== 1 || paragraph?.type.name !== 'paragraph') {
    state.next(node.content)
    return
  }
  state.next(trimTrailingBreaks(paragraph.content))
}

const originalSchema = tableNodes({
  tableGroup: 'block',
  cellContent: 'paragraph',
  cellAttributes: {
    // A column of a GFM table can have no alignment (`| --- |`), and its
    // cells then have a `null` alignment. Such a cell gets no inline style, so
    // the style sheet of the host decides how it looks.
    alignment: {
      default: 'left',
      getFromDOM: (dom) => dom.style.textAlign || 'left',
      setDOMAttr: (value, attrs) => {
        if (value) attrs.style = `text-align: ${value}`
      },
    },
  },
})

/// A GFM table has no merged cells, so the span of a pasted cell is dropped.
/// prosemirror-tables reads `colspan` and `rowspan` from the DOM without a
/// limit and fills the table up to its widest row, so `colspan="1000000"`
/// became a million cells and froze the editor. A cell that spans columns
/// has one width for each of them, which fits no single column either.
function withoutSpan(rules: readonly TagParseRule[] | undefined) {
  return rules?.map((rule): TagParseRule => ({
    ...rule,
    getAttrs: (dom) => {
      const attrs = rule.getAttrs?.(dom)
      if (!attrs) return attrs ?? null

      return {
        ...attrs,
        colspan: 1,
        rowspan: 1,
        colwidth: attrs.colwidth?.length === 1 ? attrs.colwidth : null,
      }
    },
  }))
}

// GFM lets a body row have fewer cells than the header row. The missing
// cells are empty. Add them here, because the table commands of
// prosemirror-tables move or delete the wrong cells when a row is short.
function padRow(cells: MarkdownNode[], width: number): MarkdownNode[] {
  if (cells.length >= width) return cells
  const padding = Array.from(
    { length: width - cells.length },
    (): MarkdownNode => ({ type: 'tableCell', children: [] })
  )
  return [...cells, ...padding]
}

/// Schema for table node.
export const tableSchema = $nodeSchema('table', () => ({
  ...originalSchema.table,
  content: 'table_header_row table_row+',
  disableDropCursor: true,
  parseMarkdown: {
    match: (node) => node.type === 'table',
    runner: (state, node, type) => {
      const align = node.align as (string | null)[]
      const children = (node.children as MarkdownNode[]).map((x, i) => ({
        ...x,
        children: padRow(x.children ?? [], align.length),
        align,
        isHeader: i === 0,
      }))
      state.openNode(type)
      state.next(children)
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'table',
    runner: (state, node) => {
      const firstLine = node.content.firstChild?.content
      if (!firstLine) return

      const align: (string | null)[] = []
      firstLine.forEach((cell) => {
        align.push(cell.attrs.alignment)
      })
      state.openNode('table', undefined, { align })
      state.next(node.content)
      state.closeNode()
    },
  },
}))

withMeta(tableSchema.node, {
  displayName: 'NodeSchema<table>',
  group: 'Table',
})

withMeta(tableSchema.ctx, {
  displayName: 'NodeSchemaCtx<table>',
  group: 'Table',
})

/// Schema for table header row node.
export const tableHeaderRowSchema = $nodeSchema('table_header_row', () => ({
  ...originalSchema.table_row,
  disableDropCursor: true,
  content: '(table_header)*',
  parseDOM: [
    { tag: 'tr[data-is-header]' },
    {
      tag: 'tr',
      getAttrs: (dom: HTMLElement) => {
        if (dom instanceof HTMLElement) {
          const hasHeader = dom.querySelector('th')
          return hasHeader ? {} : false
        }
        return false
      },
    },
  ],
  toDOM() {
    return ['tr', { 'data-is-header': true }, 0]
  },
  parseMarkdown: {
    match: (node) => Boolean(node.type === 'tableRow' && node.isHeader),
    runner: (state, node, type) => {
      const align = node.align as (string | null)[]
      const children = (node.children as MarkdownNode[]).map((x, i) => ({
        ...x,
        align: align[i],
        isHeader: node.isHeader,
      }))
      state.openNode(type)
      state.next(children)
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'table_header_row',
    runner: (state, node) => {
      // An empty row needs no table row, and skipping it keeps remark
      // from crashing.
      if (node.content.size === 0) {
        return
      }
      state.openNode('tableRow', undefined, { isHeader: true })
      state.next(node.content)
      state.closeNode()
    },
  },
}))

withMeta(tableHeaderRowSchema.node, {
  displayName: 'NodeSchema<tableHeaderRow>',
  group: 'Table',
})

withMeta(tableHeaderRowSchema.ctx, {
  displayName: 'NodeSchemaCtx<tableHeaderRow>',
  group: 'Table',
})

/// Schema for table row node.
export const tableRowSchema = $nodeSchema('table_row', () => ({
  ...originalSchema.table_row,
  disableDropCursor: true,
  content: '(table_cell)*',
  parseMarkdown: {
    match: (node) => node.type === 'tableRow',
    runner: (state, node, type) => {
      const align = node.align as (string | null)[]
      const children = (node.children as MarkdownNode[]).map((x, i) => ({
        ...x,
        align: align[i],
      }))
      state.openNode(type)
      state.next(children)
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'table_row',
    runner: (state, node) => {
      // An empty row needs no table row, and skipping it keeps remark
      // from crashing.
      if (node.content.size === 0) {
        return
      }
      state.openNode('tableRow')
      state.next(node.content)
      state.closeNode()
    },
  },
}))

withMeta(tableRowSchema.node, {
  displayName: 'NodeSchema<tableRow>',
  group: 'Table',
})

withMeta(tableRowSchema.ctx, {
  displayName: 'NodeSchemaCtx<tableRow>',
  group: 'Table',
})

/// Schema for table cell node.
export const tableCellSchema = $nodeSchema('table_cell', () => ({
  ...originalSchema.table_cell,
  disableDropCursor: true,
  parseDOM: withoutSpan(originalSchema.table_cell.parseDOM),
  parseMarkdown: {
    match: (node) => node.type === 'tableCell' && !node.isHeader,
    runner: (state, node, type) => {
      const align = node.align as string
      state
        .openNode(type, { alignment: align })
        .openNode(state.schema.nodes.paragraph as NodeType)
        .next(node.children)
        .closeNode()
        .closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'table_cell',
    runner: (state, node) => {
      state.openNode('tableCell')
      serializeCellContent(state, node)
      state.closeNode()
    },
  },
}))

withMeta(tableCellSchema.node, {
  displayName: 'NodeSchema<tableCell>',
  group: 'Table',
})

withMeta(tableCellSchema.ctx, {
  displayName: 'NodeSchemaCtx<tableCell>',
  group: 'Table',
})

/// Schema for table header node.
export const tableHeaderSchema = $nodeSchema('table_header', () => ({
  ...originalSchema.table_header,
  disableDropCursor: true,
  parseDOM: withoutSpan(originalSchema.table_header.parseDOM),
  parseMarkdown: {
    match: (node) => node.type === 'tableCell' && !!node.isHeader,
    runner: (state, node, type) => {
      const align = node.align as string
      state.openNode(type, { alignment: align })
      state.openNode(state.schema.nodes.paragraph as NodeType)
      state.next(node.children)
      state.closeNode()
      state.closeNode()
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === 'table_header',
    runner: (state, node) => {
      state.openNode('tableCell')
      serializeCellContent(state, node)
      state.closeNode()
    },
  },
}))

withMeta(tableHeaderSchema.node, {
  displayName: 'NodeSchema<tableHeader>',
  group: 'Table',
})

withMeta(tableHeaderSchema.ctx, {
  displayName: 'NodeSchemaCtx<tableHeader>',
  group: 'Table',
})
