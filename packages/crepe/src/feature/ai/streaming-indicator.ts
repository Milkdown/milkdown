import type { Ctx } from '@milkdown/kit/ctx'
import type { StreamingState } from '@milkdown/kit/plugin/streaming'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorState } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx } from '@milkdown/kit/core'
import { diffPluginKey } from '@milkdown/kit/plugin/diff'
import {
  abortStreamingCmd,
  streamingConfig,
  streamingPluginKey,
} from '@milkdown/kit/plugin/streaming'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

import type { AIStreamingIndicatorConfig } from './types'

import { useCrepeLocale } from '../../core/slice'
import { withMeta } from '../../utils'
import {
  abortAICmd,
  abortAIForReadonly,
  aiSessionCtx,
  releaseAIStream,
} from './commands'

const CLASS_PREFIX = 'milkdown-ai-streaming'
const SPINNER_PERIOD_MS = 800

const indicatorKey = new PluginKey<DecorationSet>(
  'CREPE_AI_STREAMING_INDICATOR'
)

/// One spinner per streaming session. The rotation is driven by
/// requestAnimationFrame instead of CSS keyframes so that DOM moves
/// (which happen every chunk as the indicator's position advances) do
/// not reset the animation back to 0deg.
class IndicatorWidget {
  readonly dom: HTMLElement
  readonly #spinner: HTMLElement
  readonly #label: HTMLElement
  readonly #fallbackLabel: string
  readonly #start = performance.now()
  #lastLabelText = ''
  #rafId = 0

  constructor(ctx: Ctx, fallbackLabel: string, cancelHint: string) {
    this.#fallbackLabel = fallbackLabel

    const dom = document.createElement('span')
    dom.className = `${CLASS_PREFIX}-indicator`
    dom.contentEditable = 'false'
    // Treat the pill as a status live region so assistive technologies
    // get notified when AI starts streaming and when the active-form
    // label changes between sessions ("Improving writing…",
    // "Translating to French…", etc.).
    dom.setAttribute('role', 'status')
    dom.setAttribute('aria-live', 'polite')

    const spinner = document.createElement('span')
    spinner.className = `${CLASS_PREFIX}-spinner`
    // The decorative rotation has no semantic value for screen readers.
    spinner.setAttribute('aria-hidden', 'true')
    dom.appendChild(spinner)

    const label = document.createElement('span')
    label.className = `${CLASS_PREFIX}-label`
    dom.appendChild(label)

    const escHint = document.createElement('span')
    escHint.className = `${CLASS_PREFIX}-esc`
    escHint.textContent = cancelHint
    dom.appendChild(escHint)

    this.dom = dom
    this.#spinner = spinner
    this.#label = label
    this.setLabel(ctx)
    this.#tick()
  }

  setLabel(ctx: Ctx) {
    const session = ctx.get(aiSessionCtx.key)
    const text = `${session.label || this.#fallbackLabel}…`
    if (text === this.#lastLabelText) return
    this.#lastLabelText = text
    this.#label.textContent = text
  }

  destroy() {
    if (this.#rafId) cancelAnimationFrame(this.#rafId)
    this.#rafId = 0
  }

  #tick = () => {
    const elapsed = performance.now() - this.#start
    const angle = (elapsed / SPINNER_PERIOD_MS) * 360
    this.#spinner.style.transform = `rotate(${angle}deg)`
    this.#rafId = requestAnimationFrame(this.#tick)
  }
}

/// Where the content of the stream ends in the document. The content of a
/// review stream is in the widgets of the diff review. The last one is at
/// the end of the last change, which can be after the range of the stream.
function contentEnd(state: EditorState, stream: StreamingState): number {
  const end = stream.insertEndPos ?? 0
  const review = stream.mode === 'review' ? diffPluginKey.getState(state) : null
  const last = review?.changes.at(-1)
  return last ? Math.max(end, last.toA) : end
}

interface StreamingIndicatorPluginOptions {
  config?: AIStreamingIndicatorConfig
}

export function streamingIndicatorPlugin(
  options: StreamingIndicatorPluginOptions = {}
) {
  const { config } = options

  const plugin = $prose((ctx) => {
    let widget: IndicatorWidget | null = null

    function ensureWidget(): IndicatorWidget {
      if (!widget) {
        // Read for each pill, so the next one follows `setLocale`.
        const locale = useCrepeLocale(ctx)
        widget = new IndicatorWidget(
          ctx,
          config?.fallbackLabel ?? locale['ai.generating'],
          config?.cancelHint ?? locale['ai.cancelHint']
        )
      } else widget.setLabel(ctx)
      return widget
    }

    function dropWidget(): void {
      if (widget) {
        widget.destroy()
        widget = null
      }
    }

    function buildSet(doc: Node, end: number): DecorationSet {
      const pos = Math.min(end, doc.content.size)
      const decoration = Decoration.widget(pos, ensureWidget().dom, {
        side: 1,
        key: 'ai-streaming-indicator',
      })
      return DecorationSet.create(doc, [decoration])
    }

    // The content of a review stream is a decoration, so the selection
    // does not move with it. The pill is after the content.
    function followReview(view: EditorView, prevState: EditorState): void {
      if (!ctx.get(streamingConfig.key).scrollFollow) return
      if (streamingPluginKey.getState(view.state)?.mode !== 'review') return
      const target = diffPluginKey.getState(view.state)?.newDoc
      if (target === diffPluginKey.getState(prevState)?.newDoc) return
      widget?.dom.scrollIntoView?.({ block: 'nearest' })
    }

    return new Plugin<DecorationSet>({
      key: indicatorKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, decorations, _oldState, newState) {
          const streaming = streamingPluginKey.getState(newState)
          // A direct stream with no range replaces the full document.
          if (
            !streaming?.active ||
            (streaming.insertEndPos == null && streaming.mode === 'direct')
          ) {
            dropWidget()
            return DecorationSet.empty
          }
          if (tr.getMeta(streamingPluginKey) || tr.docChanged) {
            return buildSet(newState.doc, contentEnd(newState, streaming))
          }
          return decorations.map(tr.mapping, tr.doc)
        },
      },
      view() {
        return {
          // Read-only means that no party changes the document. An AI
          // session that runs when the editor becomes read-only stops,
          // and the document goes back to its state before the session.
          // `setProps` and each transaction call this update. The view of
          // the streaming plugin can flush one chunk before this hook runs
          // on the same update. The abort then restores the document.
          // A stream that host code starts goes on, also while an AI
          // session runs. `onAbort` gets `'readonly'`.
          update(view, prevState) {
            // The stream of the AI session stops when the streaming
            // plugin becomes inactive. A later stream belongs to host
            // code, so an abort of the AI session leaves it alone.
            const wasActive = streamingPluginKey.getState(prevState)?.active
            const isActive = streamingPluginKey.getState(view.state)?.active
            if (wasActive && !isActive) releaseAIStream(ctx)
            if (isActive) followReview(view, prevState)
            if (view.editable) return
            abortAIForReadonly(ctx)
          },
          destroy() {
            dropWidget()
          },
        }
      },
      props: {
        // The theme hides the accept and reject buttons of each change
        // while the review still streams.
        attributes(state): Record<string, string> {
          const stream = streamingPluginKey.getState(state)
          return stream?.active && stream.mode === 'review'
            ? { class: `${CLASS_PREFIX}-review` }
            : {}
        },
        decorations(state) {
          return indicatorKey.getState(state) ?? DecorationSet.empty
        },
        handleKeyDown(view, event) {
          if (event.key !== 'Escape') return false
          const commands = ctx.get(commandsCtx)
          // AI-driven session: route through abortAICmd so the AI
          // session state (abortController, label) cleans up too.
          if (ctx.get(aiSessionCtx.key).abortController) {
            event.preventDefault()
            commands.call(abortAICmd.key, { keep: true })
            return true
          }
          // A manual streaming session runs with no AI session in
          // flight, so abort the streaming plugin directly. The pill
          // shows an "Esc to cancel" hint that must stay true.
          if (streamingPluginKey.getState(view.state)?.active) {
            event.preventDefault()
            commands.call(abortStreamingCmd.key, { keep: true })
            return true
          }
          return false
        },
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<aiStreamingIndicator>',
    group: 'AI',
  })
}
