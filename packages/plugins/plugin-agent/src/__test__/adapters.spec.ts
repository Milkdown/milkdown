import { describe, expect, it } from 'vitest'

import type { AgentTool, AgentToolResult, JSONSchema } from '..'

import {
  toAnthropicToolResult,
  toAnthropicTools,
  toMCPToolResult,
  toMCPTools,
  toOpenAIChatToolResult,
  toOpenAIChatTools,
  toOpenAIResponsesToolResult,
  toOpenAIResponsesTools,
  toolResultText,
} from '..'
import { createSession } from './helpers'

const schema = Object.freeze<JSONSchema>({
  type: 'object',
  properties: { from: { type: 'string', description: 'The first ref.' } },
  required: ['from'],
  additionalProperties: false,
})

const execute = async (): Promise<AgentToolResult> => ({
  ok: true,
  content: '',
})

const tools: readonly AgentTool[] = Object.freeze([
  Object.freeze<AgentTool>({
    name: 'read_part',
    description: 'Read a part.',
    inputSchema: schema,
    readOnly: true,
    execute,
  }),
  Object.freeze<AgentTool>({
    name: 'write_part',
    description: 'Write a part.',
    inputSchema: { type: 'object', properties: {} },
    readOnly: false,
    execute,
  }),
])

const success = Object.freeze<AgentToolResult>({
  ok: true,
  content: 'Block b1: 1 of 1.',
})
const failure = Object.freeze<AgentToolResult>({
  ok: false,
  error: { code: 'stale', message: 'Read block b1 again.' },
})

describe('toolResultText', () => {
  it('gives the content of a success', () => {
    expect(toolResultText(success)).toBe('Block b1: 1 of 1.')
  })

  it('gives the code and the message of a failure', () => {
    expect(toolResultText(failure)).toBe('stale error: Read block b1 again.')
  })
})

describe('Anthropic', () => {
  it('maps the tools', () => {
    expect(toAnthropicTools(tools)).toEqual([
      {
        name: 'read_part',
        description: 'Read a part.',
        input_schema: schema,
      },
      {
        name: 'write_part',
        description: 'Write a part.',
        input_schema: { type: 'object', properties: {} },
      },
    ])
  })

  it('maps a success', () => {
    expect(toAnthropicToolResult('toolu_1', success)).toStrictEqual({
      type: 'tool_result',
      tool_use_id: 'toolu_1',
      content: 'Block b1: 1 of 1.',
    })
  })

  it('maps a failure with is_error', () => {
    expect(toAnthropicToolResult('toolu_2', failure)).toStrictEqual({
      type: 'tool_result',
      tool_use_id: 'toolu_2',
      content: 'stale error: Read block b1 again.',
      is_error: true,
    })
  })
})

describe('OpenAI Responses', () => {
  it('maps the tools', () => {
    expect(toOpenAIResponsesTools(tools)).toStrictEqual([
      {
        type: 'function',
        name: 'read_part',
        description: 'Read a part.',
        parameters: schema,
        strict: false,
      },
      {
        type: 'function',
        name: 'write_part',
        description: 'Write a part.',
        parameters: { type: 'object', properties: {} },
        strict: false,
      },
    ])
  })

  it('maps a success and a failure', () => {
    expect(toOpenAIResponsesToolResult('call_1', success)).toStrictEqual({
      type: 'function_call_output',
      call_id: 'call_1',
      output: 'Block b1: 1 of 1.',
    })
    expect(toOpenAIResponsesToolResult('call_2', failure)).toStrictEqual({
      type: 'function_call_output',
      call_id: 'call_2',
      output: 'stale error: Read block b1 again.',
    })
  })
})

describe('OpenAI Chat Completions', () => {
  it('maps the tools', () => {
    expect(toOpenAIChatTools(tools)).toStrictEqual([
      {
        type: 'function',
        function: {
          name: 'read_part',
          description: 'Read a part.',
          parameters: schema,
          strict: false,
        },
      },
      {
        type: 'function',
        function: {
          name: 'write_part',
          description: 'Write a part.',
          parameters: { type: 'object', properties: {} },
          strict: false,
        },
      },
    ])
  })

  it('maps a success and a failure', () => {
    expect(toOpenAIChatToolResult('call_1', success)).toStrictEqual({
      role: 'tool',
      tool_call_id: 'call_1',
      content: 'Block b1: 1 of 1.',
    })
    expect(toOpenAIChatToolResult('call_2', failure)).toStrictEqual({
      role: 'tool',
      tool_call_id: 'call_2',
      content: 'stale error: Read block b1 again.',
    })
  })
})

describe('MCP', () => {
  it('maps the tools with the read-only hint', () => {
    expect(toMCPTools(tools)).toStrictEqual([
      {
        name: 'read_part',
        description: 'Read a part.',
        inputSchema: schema,
        annotations: { readOnlyHint: true },
      },
      {
        name: 'write_part',
        description: 'Write a part.',
        inputSchema: { type: 'object', properties: {} },
        annotations: { readOnlyHint: false },
      },
    ])
  })

  it('maps a success and a failure', () => {
    expect(toMCPToolResult(success)).toStrictEqual({
      content: [{ type: 'text', text: 'Block b1: 1 of 1.' }],
      isError: false,
    })
    expect(toMCPToolResult(failure)).toStrictEqual({
      content: [{ type: 'text', text: 'stale error: Read block b1 again.' }],
      isError: true,
    })
  })
})

describe('the tools of a session', () => {
  it('give valid definitions for each provider', async () => {
    const { session } = await createSession('Text')
    const names = session.tools.map((tool) => tool.name)
    const anthropic = toAnthropicTools(session.tools)
    expect(anthropic.map((tool) => tool.name)).toEqual(names)
    for (const [i, tool] of anthropic.entries()) {
      expect(tool.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/)
      expect(tool.input_schema).toEqual(session.tools[i]!.inputSchema)
      expect(tool.input_schema.type).toBe('object')
    }
    // The copy does not change the schema of the session.
    expect(anthropic[0]!.input_schema).not.toBe(session.tools[0]!.inputSchema)
  })

  it('give a result for an unknown tool', async () => {
    const { session } = await createSession('Text')
    const result = toMCPToolResult(await session.call('no_such_tool', {}))
    expect(result.isError).toBe(true)
    expect(result.content[0]!.text).toMatch(
      /^unknown_tool error: No tool has the name "no_such_tool"\./
    )
  })
})
