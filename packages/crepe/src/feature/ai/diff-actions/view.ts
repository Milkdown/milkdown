import type { Ctx } from '@milkdown/kit/ctx'
import type { PluginView } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import {
  acceptAllDiffsCmd,
  clearDiffReviewCmd,
  diffPluginKey,
} from '@milkdown/kit/plugin/diff'
import { streamingPluginKey } from '@milkdown/kit/plugin/streaming'
import { TextSelection } from '@milkdown/kit/prose/state'
import DOMPurify from 'dompurify'

import { isAgentReview } from '../agent-session'
import { aiSessionCtx, runAICmd } from '../commands'
import { aiDiffOwnerCtx, currentDiffOwner, diffStarts } from './owner'

const PANEL_CLASS = 'milkdown-ai-diff-actions'

/// An icon in `ResolvedDiffActionsConfig` is a user-supplied SVG string,
/// so it passes through DOMPurify before it reaches `innerHTML`. The
/// shared `Icon` component sanitizes a Vue-rendered icon the same way.
function setSanitizedIcon(host: HTMLElement, svg: string): void {
  host.innerHTML = DOMPurify.sanitize(svg.trim())
}

/// The fully resolved diff actions config. Every field carries a value,
/// so the view needs no knowledge of the defaults.
export interface ResolvedDiffActionsConfig {
  retryLabel: string
  rejectAllLabel: string
  acceptAllLabel: string
  retryIcon: string
  rejectIcon: string
  acceptIcon: string
  enterKeyIcon: string
  modSymbol: string
}

function createIcon(svg: string): HTMLElement {
  const span = document.createElement('span')
  span.className = `${PANEL_CLASS}-icon`
  setSanitizedIcon(span, svg)
  return span
}

export class DiffActionsPanelView implements PluginView {
  readonly #panel: HTMLElement
  readonly #host: HTMLElement
  readonly #retryBtn: HTMLButtonElement
  readonly #rejectBtn: HTMLButtonElement
  readonly #acceptBtn: HTMLButtonElement
  readonly #config: ResolvedDiffActionsConfig
  #visible = false

  /// The panel keeps no state of the review. The owner of the review,
  /// and the document at its start, are in `aiDiffOwnerCtx`, so that a
  /// new panel, which ProseMirror makes when the plugins change, goes on
  /// with the same review.
  constructor(
    readonly ctx: Ctx,
    view: EditorView,
    config: ResolvedDiffActionsConfig
  ) {
    this.#config = config
    this.#host = this.#findHost(view)

    const panel = document.createElement('div')
    panel.className = PANEL_CLASS
    panel.dataset.show = 'false'
    panel.dataset.owner = ''

    this.#retryBtn = this.#makeButton(
      'retry',
      config.retryIcon,
      config.retryLabel,
      this.#retry
    )
    panel.appendChild(this.#retryBtn)
    this.#rejectBtn = this.#makeButton(
      'reject',
      config.rejectIcon,
      config.rejectAllLabel,
      this.#rejectAll
    )
    panel.appendChild(this.#rejectBtn)
    const acceptBtn = this.#makeButton(
      'accept',
      config.acceptIcon,
      config.acceptAllLabel,
      this.#acceptAll
    )
    acceptBtn.appendChild(this.#makeShortcutChip())
    panel.appendChild(acceptBtn)
    this.#acceptBtn = acceptBtn

    this.#panel = panel
    this.#host.appendChild(panel)
    this.update(view)
  }

  /// Set the labels of the buttons again, when the locale changes.
  setLabels(
    labels: Pick<
      ResolvedDiffActionsConfig,
      'retryLabel' | 'rejectAllLabel' | 'acceptAllLabel'
    >
  ): void {
    const set = (btn: HTMLButtonElement, label: string) => {
      const text = btn.querySelector(`.${PANEL_CLASS}-btn-label`)
      if (text) text.textContent = label
    }
    set(this.#retryBtn, labels.retryLabel)
    set(this.#rejectBtn, labels.rejectAllLabel)
    set(this.#acceptBtn, labels.acceptAllLabel)
  }

  #findHost(view: EditorView): HTMLElement {
    return (view.dom.closest('.milkdown') as HTMLElement) ?? document.body
  }

  #makeButton(
    variant: 'retry' | 'reject' | 'accept',
    icon: string,
    label: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `${PANEL_CLASS}-btn ${PANEL_CLASS}-btn-${variant}`
    btn.appendChild(createIcon(icon))
    const text = document.createElement('span')
    text.className = `${PANEL_CLASS}-btn-label`
    text.textContent = label
    btn.appendChild(text)
    btn.addEventListener('mousedown', (e) => e.preventDefault())
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      onClick()
    })
    return btn
  }

  #makeShortcutChip(): HTMLElement {
    const shortcut = document.createElement('span')
    shortcut.className = `${PANEL_CLASS}-shortcut`
    const cmd = document.createElement('span')
    cmd.textContent = this.#config.modSymbol
    const enter = document.createElement('span')
    enter.className = `${PANEL_CLASS}-shortcut-icon`
    setSanitizedIcon(enter, this.#config.enterKeyIcon)
    shortcut.append(cmd, enter)
    return shortcut
  }

  #retry = (): void => {
    const session = this.ctx.get(aiSessionCtx.key)
    if (!session.lastInstruction) return
    // Retry needs a diff that came from this AI session and no accepted
    // individual diff. `clearDiffReviewCmd` only exits diff mode and
    // rolls back no accepted change, so the stored range would point at
    // shifted text.
    if (!this.#canRetry()) return

    const commands = this.ctx.get(commandsCtx)
    commands.call(clearDiffReviewCmd.key)
    const editorView = this.ctx.get(editorViewCtx)
    const { doc } = editorView.state
    const from = Math.min(Math.max(session.lastFrom, 0), doc.content.size)
    const to = Math.min(Math.max(session.lastTo, 0), doc.content.size)
    editorView.dispatch(
      editorView.state.tr.setSelection(
        TextSelection.create(editorView.state.doc, from, to)
      )
    )
    commands.call(runAICmd.key, {
      instruction: session.lastInstruction,
      label: session.lastLabel,
    })
  }

  #canRetry(): boolean {
    const editorView = this.ctx.get(editorViewCtx)
    const record = currentDiffOwner(this.ctx, editorView.state)
    if (record?.owner !== 'ai') return false
    // `runAICmd` rejects in a read-only editor. Retry then must not clear
    // the review first.
    if (!editorView.editable) return false
    return editorView.state.doc.eq(record.doc)
  }

  #rejectAll = (): void => {
    this.ctx.get(commandsCtx).call(clearDiffReviewCmd.key)
  }

  #acceptAll = (): void => {
    // A read-only view does not take a change of the review.
    if (!this.ctx.get(editorViewCtx).editable) return
    this.ctx.get(commandsCtx).call(acceptAllDiffsCmd.key)
  }

  update(view: EditorView): void {
    // A handler can destroy the editor inside a dispatch. Its context is
    // then gone.
    if (!this.ctx.isInjected(aiDiffOwnerCtx.key)) return
    const { state } = view
    const diffActive = !!diffPluginKey.getState(state)?.active
    const last = this.ctx.get(aiDiffOwnerCtx.key)
    let record = currentDiffOwner(this.ctx, state)

    if (last && !record) {
      // The review of the record ended, or a new review took its place.
      // Clear the record and the session-level flag, so that a later
      // manual review does not pick up stale ownership.
      this.ctx.set(aiDiffOwnerCtx.key, null)
      if (!diffActive) this.#clearAIFlag()
    }

    if (diffActive && !record) {
      // A review starts. Capture ownership now; from this point on any
      // doc drift means the user has accepted individual diffs, or a
      // remote change came in. The
      // agent session tells in this update that its `commit` started
      // the review. Retry has no meaning for it, because the host owns
      // the loop of the agent. The AI flag is for one review only.
      const session = this.ctx.get(aiSessionCtx.key)
      record = {
        owner: isAgentReview(this.ctx)
          ? 'agent'
          : session.diffOwnedByAI || session.streamOwnedByAI
            ? 'ai'
            : null,
        start: diffStarts(state),
        doc: state.doc,
      }
      this.ctx.set(aiDiffOwnerCtx.key, record)
      this.#clearAIFlag()
    }

    const owner = record?.owner ?? null

    // Render only for AI-owned diff reviews. Non-AI diffs (started via
    // `startDiffReviewCmd` directly) are left to whatever UX the host
    // had in place before this feature shipped.
    const shouldShow = owner !== null
    if (shouldShow !== this.#visible) {
      this.#visible = shouldShow
      this.#panel.dataset.show = shouldShow ? 'true' : 'false'
    }
    const ownerName = owner ?? ''
    if (this.#panel.dataset.owner !== ownerName) {
      this.#panel.dataset.owner = ownerName
      this.#retryBtn.hidden = owner === 'agent'
    }

    if (shouldShow) {
      // Re-evaluate Retry every transaction so the button disables the
      // moment a per-change accept shifts the doc out of its initial
      // form.
      const session = this.ctx.get(aiSessionCtx.key)
      const docUntouched = !!record && view.state.doc.eq(record.doc)
      // A review that still streams takes no action.
      const streaming = !!streamingPluginKey.getState(state)?.active
      this.#rejectBtn.disabled = streaming
      this.#retryBtn.disabled =
        streaming || !session.lastInstruction || !docUntouched || !view.editable
      // A dry run, with no dispatch, tells if accept all can apply a
      // change. When it cannot, the button is disabled.
      const canAcceptAll = this.ctx
        .get(commandsCtx)
        .get(acceptAllDiffsCmd.key)()(view.state)
      this.#acceptBtn.disabled = streaming || !canAcceptAll || !view.editable
    }
  }

  #clearAIFlag(): void {
    const session = this.ctx.get(aiSessionCtx.key)
    if (session.diffOwnedByAI)
      this.ctx.set(aiSessionCtx.key, { ...session, diffOwnedByAI: false })
  }

  destroy(): void {
    // The record of the review stays: a new panel goes on with it.
    this.#panel.remove()
  }
}
