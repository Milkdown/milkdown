import type { AgentTool, AgentToolResult } from '../types'
import type { ObjectSchema } from './text'

import { objectSchema, toolResultText } from './text'

// The functions of OpenAI have no error flag. Thus a failure is only in
// the text of the output: the code and the message, see
// `toolResultText`.
//
// Each definition sets `strict: false`. Strict mode needs each property
// in `required`, so it rejects a schema with optional properties, such
// as `to` of `read_document`. The tools check their input themselves.

/// A function tool of the OpenAI Responses API.
export type OpenAIResponsesTool = {
  type: 'function'
  name: string
  description: string
  parameters: ObjectSchema
  strict: false
}

/// A `function_call_output` input item of the OpenAI Responses API.
export type OpenAIResponsesToolResult = {
  type: 'function_call_output'
  call_id: string
  output: string
}

/// A function tool of the OpenAI Chat Completions API.
export type OpenAIChatTool = {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: ObjectSchema
    strict: false
  }
}

/// A tool message of the OpenAI Chat Completions API.
export type OpenAIChatToolResult = {
  role: 'tool'
  tool_call_id: string
  content: string
}

/// Map the tools of a session to the `tools` of a request to the OpenAI
/// Responses API. OpenAI recommends this API for new projects.
export function toOpenAIResponsesTools(
  tools: readonly AgentTool[]
): OpenAIResponsesTool[] {
  return tools.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: objectSchema(tool.inputSchema),
    strict: false,
  }))
}

/// Map the result of a tool call to a `function_call_output` item for
/// the `input` of the next request to the OpenAI Responses API.
/// `callId` is the `call_id` of the `function_call` item.
export function toOpenAIResponsesToolResult(
  callId: string,
  result: AgentToolResult
): OpenAIResponsesToolResult {
  return {
    type: 'function_call_output',
    call_id: callId,
    output: toolResultText(result),
  }
}

/// Map the tools of a session to the `tools` of a request to the OpenAI
/// Chat Completions API.
export function toOpenAIChatTools(
  tools: readonly AgentTool[]
): OpenAIChatTool[] {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: objectSchema(tool.inputSchema),
      strict: false,
    },
  }))
}

/// Map the result of a tool call to a tool message for the next request
/// to the OpenAI Chat Completions API. `toolCallId` is the `id` of the
/// tool call in the assistant message.
export function toOpenAIChatToolResult(
  toolCallId: string,
  result: AgentToolResult
): OpenAIChatToolResult {
  return {
    role: 'tool',
    tool_call_id: toolCallId,
    content: toolResultText(result),
  }
}
