import type { Ctx } from '@milkdown/kit/ctx'
import type { MdxJsxAttributeNode } from '@milkdown/kit/plugin/mdx'
import type { Node } from '@milkdown/kit/prose/model'

import { parserCtx, schemaCtx, serializerCtx } from '@milkdown/kit/core'

/// Where an expression goes:
///
/// - `attribute`: in the value of an attribute of an element between
///   blocks, such as `<Chart count={3} />`.
/// - `inline-attribute`: in the value of an attribute of an element in
///   a line of text, such as `a <Icon size={3} /> b`.
/// - `text`: in a line of text, such as `{1 + 1}`.
///
/// A line of text takes less than a block does: an empty line ends its
/// paragraph, and a line that starts as a list or a heading does too.
export type MdxExpressionPlace = 'attribute' | 'inline-attribute' | 'text'

const TAG = 'x'
const ATTRIBUTE = 'a'

// A small document that holds the expression in its place.
function holderOf(ctx: Ctx, source: string, place: MdxExpressionPlace): Node {
  const schema = ctx.get(schemaCtx)
  const { nodes } = schema
  const attributes: MdxJsxAttributeNode[] = [
    {
      type: 'mdxJsxAttribute',
      name: ATTRIBUTE,
      value: { type: 'mdxJsxAttributeValueExpression', value: source },
    },
  ]
  if (place === 'attribute')
    return nodes.doc!.create(
      null,
      nodes.mdx_jsx_flow!.create({ name: TAG, attributes })
    )

  const inline =
    place === 'text'
      ? nodes.mdx_text_expression!.create({ value: source })
      : nodes.mdx_jsx_text!.create({ name: TAG, attributes })
  return nodes.doc!.create(
    null,
    nodes.paragraph!.create(null, [schema.text(`${TAG} `), inline])
  )
}

/// Whether `source` is an expression that the document can keep. The
/// editor writes an expression as it is, in braces, and an expression
/// that is not valid makes the text around it an `mdx_invalid` block when
/// the document is read again.
///
/// It writes a small document that holds the expression with the
/// serializer of the editor, reads it with the parser of the editor, and
/// checks that the same document comes back. It does not touch the
/// document of the editor. The parser gives the message of an error to
/// `formatMessage` of `mdxInvalidConfig`, as it does for any text.
///
/// ```typescript
/// isValidMdxExpression(ctx, 'a + 1', 'attribute') // true
/// isValidMdxExpression(ctx, 'a +', 'text') // false
/// // An empty line ends the paragraph that the element is in.
/// isValidMdxExpression(ctx, '[\n\n]', 'inline-attribute') // false
/// ```
export function isValidMdxExpression(
  ctx: Ctx,
  source: string,
  place: MdxExpressionPlace
): boolean {
  // The serializer writes an attribute with an empty expression, and
  // the editor reads it as one. It is still not an expression.
  if (place !== 'text' && source.trim() === '') return false
  try {
    const holder = holderOf(ctx, source, place)
    const markdown = ctx.get(serializerCtx)(holder)
    return ctx.get(parserCtx)(markdown).eq(holder)
  } catch {
    return false
  }
}
