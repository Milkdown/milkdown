import type { Ctx } from '@milkdown/ctx'
import type { ParseResult } from '@milkdown/transformer'

import { remarkCtx, schemaCtx } from '@milkdown/core'
import { ParserState } from '@milkdown/transformer'

/// Parse a markdown string without touching the editor. Next to the
/// document it gives the markdown tree and the place of each top-level
/// node of the document in the string.
///
/// It parses with the schema and the remark instance of the editor. A
/// parser that a plugin put into `parserCtx` is not used, so the document
/// can differ from the one that such a parser gives.
///
/// ```typescript
/// const { doc, ast, blocks } = editor.action(parseMarkdown(markdown))
/// // `blocks` is `null` when the places are not known, and so is the
/// // entry of a node with no known place. An empty document has none.
/// const first = blocks?.[0]
/// if (first) markdown.slice(first.from, first.to) // the text of doc.child(0)
/// ```
export function parseMarkdown(markdown: string) {
  return (ctx: Ctx): ParseResult =>
    new ParserState(ctx.get(schemaCtx))
      .run(ctx.get(remarkCtx), markdown)
      .toResult()
}
