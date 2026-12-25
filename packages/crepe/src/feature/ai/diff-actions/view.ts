import type { Ctx } from '@milkdown/kit/ctx'
import type { Node } from '@milkdown/kit/prose/model'
import type { PluginView } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import {
  acceptAllDiffsCmd,
  clearDiffReviewCmd,
  diffPluginKey,
} from '@milkdown/kit/plugin/diff'
import { TextSelection } from '@milkdown/kit/prose/state'
import DOMPurify from 'dompurify'

import { aiSessionCtx, runAICmd } from '../commands'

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
  /// Tracks the diff plugin's `active` flag across transactions so we
  /// can detect false→true / true→false edges independently of whether
  /// the panel is actually being shown.
  #diffActive = false
  /// The doc snapshot taken when diff review activated. A live doc that
  /// drifts from the snapshot means the user accepted a per-change diff.
  /// The stored `lastFrom` and `lastTo` then point past the original
  /// range, which makes Retry unsafe.
  #diffStartDoc: Node | null = null
  /// Whether the active diff review came from the streaming hand-off of
  /// this AI session, and not from a manual `startDiffReviewCmd` call.
  /// The value is captured at the false to true transition.
  /// The panel only renders when this is true so it doesn't take over
  /// non-AI diff flows that exist independently of the AI feature.
  #ownedByAI = false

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
    if (!this.#ownedByAI || !this.#canRetry()) return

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
    if (!this.#diffStartDoc) return false
    const editorView = this.ctx.get(editorViewCtx)
    // `runAICmd` rejects in a read-only editor. Retry then must not clear
    // the review first.
    if (!editorView.editable) return false
    return editorView.state.doc.eq(this.#diffStartDoc)
  }

  #rejectAll = (): void => {
    this.ctx.get(commandsCtx).call(clearDiffReviewCmd.key)
  }

  #acceptAll = (): void => {
    this.ctx.get(commandsCtx).call(acceptAllDiffsCmd.key)
  }

  update(view: EditorView): void {
    const diffActive = !!diffPluginKey.getState(view.state)?.active

    if (diffActive !== this.#diffActive) {
      this.#diffActive = diffActive
      if (diffActive) {
        // false → true. Capture ownership now; from this point on any
        // doc drift means the user has accepted individual diffs.
        const session = this.ctx.get(aiSessionCtx.key)
        this.#ownedByAI = session.diffOwnedByAI
        this.#diffStartDoc = view.state.doc
      } else {
        // true → false. Clear local state and the session-level flag so
        // a subsequent manual diff doesn't pick up stale ownership.
        this.#ownedByAI = false
        this.#diffStartDoc = null
        const session = this.ctx.get(aiSessionCtx.key)
        if (session.diffOwnedByAI) {
          this.ctx.set(aiSessionCtx.key, {
            ...session,
            diffOwnedByAI: false,
          })
        }
      }
    }

    // Render only for AI-owned diff reviews. Non-AI diffs (started via
    // `startDiffReviewCmd` directly) are left to whatever UX the host
    // had in place before this feature shipped.
    const shouldShow = diffActive && this.#ownedByAI
    if (shouldShow !== this.#visible) {
      this.#visible = shouldShow
      this.#panel.dataset.show = shouldShow ? 'true' : 'false'
    }

    if (shouldShow) {
      // Re-evaluate Retry every transaction so the button disables the
      // moment a per-change accept shifts the doc out of its initial
      // form.
      const session = this.ctx.get(aiSessionCtx.key)
      const docUntouched =
        !!this.#diffStartDoc && view.state.doc.eq(this.#diffStartDoc)
      this.#retryBtn.disabled =
        !session.lastInstruction || !docUntouched || !view.editable
      // A dry run, with no dispatch, tells if accept all can apply a
      // change. When it cannot, the button is disabled.
      const canAcceptAll = this.ctx
        .get(commandsCtx)
        .get(acceptAllDiffsCmd.key)()(view.state)
      this.#acceptBtn.disabled = !canAcceptAll
    }
  }

  destroy(): void {
    this.#panel.remove()
  }
}
