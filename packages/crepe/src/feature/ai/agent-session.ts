import type { Ctx } from '@milkdown/kit/ctx'
import type { AgentSession } from '@milkdown/kit/plugin/agent'

import { agentSessionCtx } from '@milkdown/kit/plugin/agent'

/// The active agent session of the editor, or `null` when no session is
/// active. The host creates a session with `createAgentSession` of
/// `@milkdown/kit/plugin/agent`.
export function activeAgentSession(ctx: Ctx): AgentSession | null {
  if (!ctx.isInjected(agentSessionCtx.key)) return null
  return ctx.get(agentSessionCtx.key)
}

/// `true` while the diff review that the active agent session started
/// with `commit` is active. It is already `true` in the view update of
/// the transaction that starts the review.
export function isAgentReview(ctx: Ctx): boolean {
  return activeAgentSession(ctx)?.reviewing ?? false
}

/// Call `fn` each time the active agent session changes: when the host
/// creates a session and when it disposes one. Returns a function that
/// removes the watcher.
export function onAgentSession(
  ctx: Ctx,
  fn: (session: AgentSession | null) => void
): () => void {
  if (!ctx.isInjected(agentSessionCtx.key)) return () => {}
  return ctx.use(agentSessionCtx.key).on(fn)
}
