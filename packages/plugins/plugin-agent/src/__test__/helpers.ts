import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { expect } from 'vitest'

import type { AgentSession, AgentToolResult, AgentConfig } from '..'

import { agent, agentConfig, createAgentSession } from '..'

const editors: Editor[] = []

/// Create an editor with commonmark, gfm and the agent plugin.
export async function createEditor(
  value: string,
  config: Partial<AgentConfig> = {}
) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(agentConfig.key, (prev) => ({ ...prev, ...config }))
    })
    .use(commonmark)
    .use(gfm)
    .use(agent)
  await editor.create()
  editors.push(editor)
  return { editor, view: editor.ctx.get(editorViewCtx) }
}

/// Create an editor and a session for it.
export async function createSession(
  value: string,
  config: Partial<AgentConfig> = {}
): Promise<{ editor: Editor; session: AgentSession }> {
  const { editor } = await createEditor(value, config)
  return { editor, session: editor.action(createAgentSession()) }
}

export async function destroyEditors() {
  await Promise.all(editors.map((editor) => editor.destroy()))
  editors.length = 0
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
