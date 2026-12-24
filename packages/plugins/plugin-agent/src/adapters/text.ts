import type { AgentToolResult, JSONSchema } from '../types'

/// The JSON Schema of a tool input in a provider format. The type of the
/// root is always `object`. The index signature makes the schema fit the
/// schema types of the provider SDKs.
export interface ObjectSchema extends JSONSchema {
  type: 'object'
  [key: string]: unknown
}

/// The text that a model reads for a tool result. For a success, it is
/// the content. For a failure, it is the code and the message, such as
/// `stale error: replace_blocks did not run, ...`. The code tells the
/// model what went wrong, and the message tells it what to do next. The
/// descriptions of the tools use the same words, such as "the result is
/// a stale error".
///
/// Use it for a provider without a helper in this package, or to show a
/// result in the chat UI.
export function toolResultText(result: AgentToolResult): string {
  return result.ok
    ? result.content
    : `${result.error.code} error: ${result.error.message}`
}

/// A shallow copy of the schema of a tool, with the type `object`. The
/// schemas of a session always have this type.
export function objectSchema(schema: JSONSchema): ObjectSchema {
  return { ...schema, type: 'object' }
}
