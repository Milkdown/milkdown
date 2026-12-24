import type { MilkdownPlugin } from '@milkdown/ctx'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { expect, onTestFinished } from 'vitest'

import type { AgentSession, AgentToolResult, AgentConfig } from '..'

import { agent, agentConfig, createAgentSession } from '..'

/// Create an editor with commonmark, gfm, the agent plugin and
/// `plugins`. The editor is destroyed when the test finishes.
export async function createEditor(
  value: string,
  config: Partial<AgentConfig> = {},
  plugins: MilkdownPlugin[] = []
) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(agentConfig.key, (prev) => ({ ...prev, ...config }))
    })
    .use(commonmark)
    .use(gfm)
    .use(agent)
    .use(plugins)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  return { editor, view: editor.ctx.get(editorViewCtx) }
}

/// Create an editor and a session for it.
export async function createSession(
  value: string,
  config: Partial<AgentConfig> = {}
): Promise<{ editor: Editor; session: AgentSession }> {
  const { editor } = await createEditor(value, config)
  return {
    editor,
    session: editor.action(createAgentSession({ mode: 'direct' })),
  }
}

/// The content of a result that must be a success.
export function content(result: AgentToolResult): string {
  if (!result.ok) throw new Error(`Expected a success: ${result.error.message}`)
  return result.content
}

/// The error of a result that must be a failure.
export function failure(result: AgentToolResult) {
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error('Expected a failure')
  return result.error
}
