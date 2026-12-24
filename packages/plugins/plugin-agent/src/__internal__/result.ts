import type { AgentErrorCode, AgentToolResult } from '../types'

export function ok(content: string): AgentToolResult {
  return { ok: true, content }
}

export function fail(code: AgentErrorCode, message: string): AgentToolResult {
  return { ok: false, error: { code, message } }
}
