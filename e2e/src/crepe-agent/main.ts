import type { AgentSessionMode } from '@milkdown/plugin-agent'
import type { Node } from '@milkdown/prose/model'

import { Crepe, CrepeFeature } from '@milkdown/crepe'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import {
  agentConfig,
  createAgentSession,
  formatReviewResult,
  proseHistoryAdapter,
  toolResultText,
} from '@milkdown/plugin-agent'
import { callCommand } from '@milkdown/utils'

import type { AgentScriptStep } from './scripted-agent'

import { setup } from '../utils'
import { findRef, resultBlocks, runAgentScript } from './scripted-agent'

// The command names match the string ids that `$command()` registers in
// plugin-streaming. A string works here because
// @milkdown/kit is no direct dependency of e2e.
setup(async () => {
  const crepe = new Crepe({
    root: '#app',
    features: {
      [CrepeFeature.AI]: true,
    },
    featureConfigs: {
      // `history` has an effect only in the direct mode: each write of
      // the agent is one undo step.
      [CrepeFeature.AI]: { agent: { history: proseHistoryAdapter } },
    },
  })
  globalThis.__crepe__ = crepe
  await crepe.create()

  globalThis.__startStreaming__ = (options) =>
    crepe.editor.action(callCommand('StartStreaming', options))
  globalThis.__pushChunk__ = (token: string) =>
    crepe.editor.action(callCommand('PushChunk', token))
  globalThis.__endStreaming__ = (options) =>
    crepe.editor.action(callCommand('EndStreaming', options))

  globalThis.__createAgentSession__ = (mode: AgentSessionMode) => {
    globalThis.__agentSession__?.dispose()
    const session = crepe.editor.action(createAgentSession({ mode }))
    globalThis.__agentSession__ = session
    globalThis.__agentReviews__ = []
    session.on('review', (result) => {
      globalThis.__agentReviews__.push(formatReviewResult(result))
    })
  }
  globalThis.__agentCall__ = async (name: string, input: unknown = {}) => {
    const result = await globalThis.__agentSession__!.call(name, input)
    return { ok: result.ok, text: toolResultText(result) }
  }
  globalThis.__protectBlock__ = (text) => {
    const count = (doc: Node) => {
      let n = 0
      doc.forEach((block) => {
        if (block.textContent === text) n++
      })
      return n
    }
    crepe.editor.ctx.update(agentConfig.key, (prev) => ({
      ...prev,
      checkWrite:
        text === null
          ? undefined
          : ({ before, after }) =>
              count(after) < count(before)
                ? `The block "${text}" must stay. Change the other blocks.`
                : undefined,
    }))
  }
  globalThis.__runAgentScript__ = (steps: AgentScriptStep[]) =>
    runAgentScript(globalThis.__agentSession__!, steps)
  globalThis.__agentRefs__ = { findRef, resultBlocks }

  return crepe.editor
}).catch(console.error)
