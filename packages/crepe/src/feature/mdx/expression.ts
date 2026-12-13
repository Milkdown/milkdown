import type { Ctx } from '@milkdown/kit/ctx'
import type { MdxJsxAttributeNode } from '@milkdown/kit/plugin/mdx'
import type { Node } from '@milkdown/kit/prose/model'

import { parserCtx } from '@milkdown/kit/core'

/// Where an expression goes: in the value of an attribute, such as
/// `count={3}`, or in a line of text, such as `{1 + 1}`.
export type MdxExpressionPlace = 'attribute' | 'text'

const TAG = 'x'
const ATTRIBUTE = 'a'

function hasInvalid(doc: Node) {
  let found = false
  doc.descendants((node) => {
    if (node.type.name === 'mdx_invalid') found = true
    return !found
  })
  return found
}

function isAttribute(doc: Node, source: string) {
  if (doc.childCount !== 1) return false
  const element = doc.firstChild!
  if (element.type.name !== 'mdx_jsx_flow' || element.attrs.name !== TAG)
    return false
  const attributes = element.attrs.attributes as MdxJsxAttributeNode[]
  if (attributes.length !== 1) return false
  const [attribute] = attributes
  return (
    attribute?.type === 'mdxJsxAttribute' &&
    attribute.name === ATTRIBUTE &&
    typeof attribute.value === 'object' &&
    attribute.value?.value === source
  )
}

function isText(doc: Node, source: string) {
  if (doc.childCount !== 1) return false
  const paragraph = doc.firstChild!
  if (paragraph.type.name !== 'paragraph' || paragraph.childCount !== 2)
    return false
  const expression = paragraph.child(1)
  return (
    expression.type.name === 'mdx_text_expression' &&
    expression.attrs.value === source
  )
}

/// Whether `source` is an expression that the document can keep. The
/// editor writes an expression as it is, in braces, and an expression
/// that is not valid makes the text around it an `mdx_invalid` block when
/// the document is read again.
///
/// It reads a small document that holds the expression with the parser
/// of the editor, and checks that the expression comes back with the
/// same source. It does not touch the document of the editor. The parser
/// gives the message of an error to `formatMessage` of
/// `mdxInvalidConfig`, as it does for any text.
///
/// ```typescript
/// isValidMdxExpression(ctx, 'a + 1', 'attribute') // true
/// isValidMdxExpression(ctx, 'a +', 'text') // false
/// ```
export function isValidMdxExpression(
  ctx: Ctx,
  source: string,
  place: MdxExpressionPlace
): boolean {
  const markdown =
    place === 'attribute'
      ? `<${TAG} ${ATTRIBUTE}={${source}} />`
      : `${TAG} {${source}}`
  let doc: Node
  try {
    doc = ctx.get(parserCtx)(markdown)
  } catch {
    return false
  }
  if (hasInvalid(doc)) return false
  return place === 'attribute' ? isAttribute(doc, source) : isText(doc, source)
}
