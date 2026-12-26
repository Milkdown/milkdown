import type { AgentErrorCode, AgentToolResult } from '../types'

import { cutText } from '../format'

export function ok(content: string): AgentToolResult {
  return { ok: true, content }
}

export function fail(code: AgentErrorCode, message: string): AgentToolResult {
  return { ok: false, error: { code, message } }
}

/// The maximum number of characters of the reason of an error in a
/// result.
const maxReasonChars = 500

/// The text of an error for a result, such as the message of an
/// `Error`. A thrown value can come from code of the host, and its
/// conversion to text can throw, for example for an object without a
/// prototype. Then the reason is a fixed text. The function never
/// throws. It cuts a long reason.
export function errorReason(error: unknown): string {
  let reason = 'an unknown error'
  try {
    const text = error instanceof Error ? error.message : String(error)
    if (typeof text === 'string') reason = text
  } catch {
    // Keep the fixed text.
  }
  return reason.length > maxReasonChars
    ? `${cutText(reason, maxReasonChars)}...`
    : reason
}

/// The result for a tool that threw `error`.
export function internalError(tool: string, error: unknown): AgentToolResult {
  return fail(
    'internal_error',
    `${tool} failed with an internal error: ${errorReason(error)}. The cause is not your input. The same call can fail again. Try a different call, or tell the user.`
  )
}
