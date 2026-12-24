import type { AgentTool, AgentToolResult } from '../types'
import type { ObjectSchema } from './text'

import { objectSchema, toolResultText } from './text'

/// A tool definition of the Anthropic Messages API.
export type AnthropicTool = {
  name: string
  description: string
  input_schema: ObjectSchema
}

/// A `tool_result` content block of the Anthropic Messages API.
export type AnthropicToolResult = {
  type: 'tool_result'
  tool_use_id: string
  content: string
  /// Only set for a failure.
  is_error?: true
}

/// Map the tools of a session to the `tools` of a request to the
/// Anthropic Messages API.
///
/// ```ts
/// const tools = toAnthropicTools(session.tools)
/// ```
export function toAnthropicTools(tools: readonly AgentTool[]): AnthropicTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: objectSchema(tool.inputSchema),
  }))
}

/// Map the result of a tool call to a `tool_result` block for the next
/// user message. `toolUseId` is the `id` of the `tool_use` block. A
/// failure gets `is_error: true`, and its content has the code and the
/// message of the error. See `toolResultText`.
///
/// Put the `tool_result` blocks of one response first in the content of
/// one user message, in the order of the `tool_use` blocks.
export function toAnthropicToolResult(
  toolUseId: string,
  result: AgentToolResult
): AnthropicToolResult {
  const block: AnthropicToolResult = {
    type: 'tool_result',
    tool_use_id: toolUseId,
    content: toolResultText(result),
  }
  if (!result.ok) block.is_error = true
  return block
}
