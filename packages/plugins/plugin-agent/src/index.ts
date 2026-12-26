import type { MilkdownPlugin } from '@milkdown/ctx'

import { agentConfig } from './agent-config'
import { blockRefPlugin } from './block-refs'
import { agentWatchCtx, agentWatchPlugin } from './review'
export { agentSessionCtx, createAgentSession } from './session'
import { agentSessionCtx } from './session'

export * from './types'
export { agentConfig } from './agent-config'
export { proseHistoryAdapter } from './history'
export { toAnthropicToolResult, toAnthropicTools } from './adapters/anthropic'
export type { AnthropicTool, AnthropicToolResult } from './adapters/anthropic'
export { toMCPToolResult, toMCPTools } from './adapters/mcp'
export type { MCPTool, MCPToolResult } from './adapters/mcp'
export {
  toOpenAIChatToolResult,
  toOpenAIChatTools,
  toOpenAIResponsesToolResult,
  toOpenAIResponsesTools,
} from './adapters/openai'
export type {
  OpenAIChatTool,
  OpenAIChatToolResult,
  OpenAIResponsesTool,
  OpenAIResponsesToolResult,
} from './adapters/openai'
export { formatReviewResult } from './review'
export { toolResultText } from './adapters/text'
export type { ObjectSchema } from './adapters/text'
export {
  blockRefPlugin,
  getBlockRefAt,
  getBlockRefs,
  resolveBlockRef,
} from './block-refs'

/// The milkdown agent plugin.
export const agent: MilkdownPlugin[] = [
  agentConfig,
  agentSessionCtx,
  agentWatchCtx,
  blockRefPlugin,
  agentWatchPlugin,
]
