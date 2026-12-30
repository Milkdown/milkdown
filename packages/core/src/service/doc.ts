import type { Schema } from '@milkdown/prose/model'
import type { Parser } from '@milkdown/transformer'

import { docTypeError } from '@milkdown/exception'
import { DOMParser, Node } from '@milkdown/prose/model'

import type { DefaultValue } from '../config'

/// Make a document from a default value.
///
/// - A string is markdown. The parser makes the document.
/// - `{ type: 'html', dom }` is an element. Its content is parsed with
///   the DOM parser of the schema.
/// - `{ type: 'json', value }` is the JSON of a document.
///
/// ```typescript
/// const doc = getDoc(value, ctx.get(parserCtx), ctx.get(schemaCtx))
/// ```
export function getDoc(
  defaultValue: DefaultValue,
  parser: Parser,
  schema: Schema
) {
  if (typeof defaultValue === 'string') return parser(defaultValue)

  if (defaultValue.type === 'html')
    return DOMParser.fromSchema(schema).parse(defaultValue.dom)

  if (defaultValue.type === 'json')
    return Node.fromJSON(schema, defaultValue.value)

  throw docTypeError(defaultValue)
}
