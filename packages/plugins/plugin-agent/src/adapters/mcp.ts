import type { AgentTool, AgentToolResult } from '../types'
import type { ObjectSchema } from './text'

import { objectSchema, toolResultText } from './text'

/// A tool of the Model Context Protocol, as in the result of
/// `tools/list`.
export type MCPTool = {
  name: string
  description: string
  inputSchema: ObjectSchema
  annotations: {
    /// `true` when the tool does not change the document.
    readOnlyHint: boolean
  }
}

/// The result of a `tools/call` request of the Model Context Protocol.
export type MCPToolResult = {
  content: { type: 'text'; text: string }[]
  isError: boolean
}

/// Map the tools of a session to the `tools` of a `tools/list` result of
/// the Model Context Protocol. `annotations.readOnlyHint` comes from
/// `readOnly`.
export function toMCPTools(tools: readonly AgentTool[]): MCPTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: objectSchema(tool.inputSchema),
    annotations: { readOnlyHint: tool.readOnly },
  }))
}

/// Map the result of a tool call to the result of a `tools/call`
/// request of the Model Context Protocol. The result has one text item.
/// A failure gets `isError: true`, and its text has the code and the
/// message of the error. See `toolResultText`.
///
/// The MCP specification says that an unknown tool name is a protocol
/// error: a JSON-RPC error with the code -32602, not a result. This
/// function does not know the name. Thus a server must check the name
/// against `session.tools` before `session.call`, and send a protocol
/// error for an unknown name. For an unknown name, `session.call` gives
/// an `unknown_tool` result, and this function would map it to a result
/// with `isError: true`.
export function toMCPToolResult(result: AgentToolResult): MCPToolResult {
  return {
    content: [{ type: 'text', text: toolResultText(result) }],
    isError: !result.ok,
  }
}
