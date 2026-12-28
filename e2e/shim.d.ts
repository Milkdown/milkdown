/* oxlint-disable no-var */
/// <reference types="node" />
/// <reference types="vite/client" />

import type { EditorView as CodeMirrorEditorView } from '@codemirror/view'
import type { CodeMirrorBlock } from '@milkdown/components/code-block'
import type { Editor, commandsCtx } from '@milkdown/core'
import type { Crepe } from '@milkdown/crepe'
import type { setCodeMirrorTheme } from '@milkdown/crepe/feature/code-mirror'
import type { Telemetry } from '@milkdown/ctx'
import type { AgentSession, AgentSessionMode } from '@milkdown/plugin-agent'
import type { EditorView } from '@milkdown/prose/view'
import type { insert, replaceAll } from '@milkdown/utils'

import type {
  AgentScriptCall,
  AgentScriptStep,
  findRef,
  resultBlocks,
} from './src/crepe-agent/scripted-agent'
import type { CollabPeer } from './src/crepe-collab/types'

declare global {
  var __milkdown__: Editor

  var __view__: EditorView
  var __setMarkdown__: (markdown: string) => void
  var __getMarkdown__: () => string

  var __inspect__: () => Telemetry[]

  var __getSelectionSnapshot__: () => string
  var __setCaretByTextOffset__: (offset: number) => void
  var __setSelection__: (from: number, to?: number) => void

  var __crepe__: Crepe

  var __defaultMarkdown__: string | undefined

  var __beforeCrepeCreate__: (crepe: Crepe) => void
  var __afterCrepeCreated__: (crepe: Crepe) => void

  var __imageBlockMaxWidth__: number | undefined
  var __imageBlockMaxHeight__: number | undefined
  var __commandsCtx__: typeof commandsCtx

  var commands: {
    toggleStrong?: () => void
    toggleEmphasis?: () => void
    addTable?: (x?: number, y?: number) => void
    addTable2?: (x?: number, y?: number) => void
  }

  var __macros__: {
    insert: typeof insert
    replaceAll: typeof replaceAll
  }

  var __CodeMirrorBlock__: typeof CodeMirrorBlock
  var __CodeMirrorEditorView__: typeof CodeMirrorEditorView
  var __setCodeMirrorTheme__: typeof setCodeMirrorTheme

  var __applyDiff__: (markdown: string) => boolean
  var __acceptAll__: () => boolean
  var __clearDiff__: () => boolean
  var __acceptChunk__: (index: number) => boolean
  var __rejectChunk__: (index: number) => boolean

  var __startStreaming__: (options?: {
    insertAt?: 'cursor' | 'selection' | number
    mode?: 'direct' | 'review'
  }) => boolean
  var __pushChunk__: (token: string) => boolean
  var __endStreaming__: () => boolean
  var __abortStreaming__: (options?: { keep?: boolean }) => boolean

  /// The two editors of the collab page. The commands of the page act
  /// on `a`.
  var __peers__: { a: CollabPeer; b: CollabPeer }
  /// Replace the content of the shared document.
  var __setShared__: (markdown: string) => void
  var __runAI__: () => boolean
  /// Give the next chunk to the provider of the AI feature. `null` ends the
  /// output.
  var __sendChunk__: (chunk: string | null) => void
  /// Remove the awareness state of `a`, as a provider does when it
  /// disconnects.
  var __disconnectAwareness__: () => void

  var __agentSession__: AgentSession | undefined
  /// The texts of `formatReviewResult` of the reviews of the session.
  var __agentReviews__: string[]
  /// Close the active agent session and start a new one.
  var __createAgentSession__: (mode: AgentSessionMode) => void
  /// Run one tool call. `text` is the text that the model reads.
  var __agentCall__: (
    name: string,
    input?: unknown
  ) => Promise<{ ok: boolean; text: string }>
  /// Set `agentConfig.checkWrite` to refuse a write of the agent that
  /// removes a top-level block with the text `text`. `null` removes the
  /// hook.
  var __protectBlock__: (text: string | null) => void
  var __runAgentScript__: (
    steps: AgentScriptStep[]
  ) => Promise<AgentScriptCall[]>
  var __agentRefs__: {
    findRef: typeof findRef
    resultBlocks: typeof resultBlocks
  }
}
