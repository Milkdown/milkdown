import type { Ctx } from '@milkdown/kit/ctx'
import type { AgentSession } from '@milkdown/kit/plugin/agent'
import type { PluginView } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { diffPluginKey } from '@milkdown/kit/plugin/diff'
import { streamingPluginKey } from '@milkdown/kit/plugin/streaming'
import DOMPurify from 'dompurify'

import { activeAgentSession, onAgentSession } from '../agent-session'

const PANEL_CLASS = 'milkdown-ai-agent-pending'

/// An icon in `ResolvedAgentPendingConfig` is a user-supplied SVG
/// string, so it passes through DOMPurify before it reaches `innerHTML`.
function setSanitizedIcon(host: HTMLElement, svg: string): void {
  host.innerHTML = DOMPurify.sanitize(svg.trim())
}

/// The fully resolved config of the indicator. Every field carries a
/// value, so the view needs no knowledge of the defaults.
export interface ResolvedAgentPendingConfig {
  label: (count: number) => string
  groupLabel: string
  reviewLabel: string
  discardLabel: string
  icon: string
  reviewIcon: string
  discardIcon: string
}

function createIcon(svg: string): HTMLElement {
  const span = document.createElement('span')
  span.className = `${PANEL_CLASS}-icon`
  // The text of the indicator and of each button says all. The icon is
  // decoration.
  span.setAttribute('aria-hidden', 'true')
  setSanitizedIcon(span, svg)
  return span
}

/// A floating panel that tells the user that the active agent session
/// has pending changes, with a Review button (`session.commit()`) and a
/// Discard button (`session.discard()`). It shows only while the active
/// session has pending changes, and no diff review and no streaming is
/// active. A diff review cannot start during streaming. In a read-only
/// view, the Review button is hidden. The panel never takes the focus,
/// and it does not change the selection.
export class AgentPendingView implements PluginView {
  readonly #panel: HTMLElement
  readonly #text: HTMLElement
  /// A status region that only a screen reader sees. It stays in the
  /// tree while the panel is hidden, so that the first count is told.
  readonly #status: HTMLElement
  readonly #reviewBtn: HTMLButtonElement
  readonly #discardBtn: HTMLButtonElement
  readonly #view: EditorView
  readonly #offSession: () => void
  #config: ResolvedAgentPendingConfig
  #session: AgentSession | null = null
  #offEvents: (() => void)[] = []
  /// The number of pending changes of `#session`. The `change` event of
  /// the session updates it, so a transaction does not read the session.
  #count = 0
  #visible = false

  constructor(
    readonly ctx: Ctx,
    view: EditorView,
    config: ResolvedAgentPendingConfig
  ) {
    this.#view = view
    this.#config = config

    const panel = document.createElement('div')
    panel.className = PANEL_CLASS
    panel.dataset.show = 'false'
    panel.dataset.count = '0'
    panel.setAttribute('role', 'group')
    panel.setAttribute('aria-label', config.groupLabel)

    const label = document.createElement('span')
    label.className = `${PANEL_CLASS}-label`
    label.appendChild(createIcon(config.icon))
    const text = document.createElement('span')
    text.className = `${PANEL_CLASS}-text`
    label.appendChild(text)
    panel.appendChild(label)
    this.#text = text

    this.#discardBtn = this.#makeButton(
      'discard',
      config.discardIcon,
      config.discardLabel,
      this.#discard
    )
    panel.appendChild(this.#discardBtn)
    this.#reviewBtn = this.#makeButton(
      'review',
      config.reviewIcon,
      config.reviewLabel,
      this.#review
    )
    panel.appendChild(this.#reviewBtn)

    this.#panel = panel
    const host = this.#findHost(view)
    host.appendChild(panel)

    // A screen reader tells the new number when it changes.
    const status = document.createElement('span')
    status.className = `${PANEL_CLASS}-status`
    status.setAttribute('role', 'status')
    host.appendChild(status)
    this.#status = status

    // A session can start after the editor. Watch the active session.
    this.#offSession = onAgentSession(ctx, (session) => this.#bind(session))
    this.#bind(activeAgentSession(ctx))
  }

  /// Set the texts again, when the locale changes.
  setLabels(
    labels: Pick<
      ResolvedAgentPendingConfig,
      'label' | 'groupLabel' | 'reviewLabel' | 'discardLabel'
    >
  ): void {
    this.#config = { ...this.#config, ...labels }
    this.#panel.setAttribute('aria-label', labels.groupLabel)
    const set = (btn: HTMLButtonElement, label: string) => {
      const text = btn.querySelector(`.${PANEL_CLASS}-btn-label`)
      if (text) text.textContent = label
    }
    set(this.#reviewBtn, labels.reviewLabel)
    set(this.#discardBtn, labels.discardLabel)
    this.#render()
  }

  #findHost(view: EditorView): HTMLElement {
    return (view.dom.closest('.milkdown') as HTMLElement) ?? document.body
  }

  #makeButton(
    variant: 'review' | 'discard',
    icon: string,
    label: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = `${PANEL_CLASS}-btn ${PANEL_CLASS}-btn-${variant}`
    btn.dataset.action = variant
    btn.appendChild(createIcon(icon))
    const text = document.createElement('span')
    text.className = `${PANEL_CLASS}-btn-label`
    text.textContent = label
    btn.appendChild(text)
    // Keep the focus and the selection in the editor on a click.
    btn.addEventListener('mousedown', (e) => e.preventDefault())
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      onClick()
    })
    return btn
  }

  #bind(session: AgentSession | null): void {
    if (session === this.#session) return
    this.#offEvents.forEach((off) => off())
    this.#offEvents = []
    this.#session = session
    this.#count = session?.pending.length ?? 0
    if (session) {
      // Events come in a microtask, after the change.
      this.#offEvents = [
        session.on('change', (pending) => {
          if (this.#session !== session) return
          this.#count = pending.length
          this.#render()
        }),
        session.on('review', () => this.#sync(session)),
      ]
    }
    this.#render()
  }

  /// Read the number of pending changes from the session again.
  #sync(session: AgentSession): void {
    if (this.#session !== session) return
    this.#count = session.pending.length
    this.#render()
  }

  #review = (): void => {
    const session = this.#session
    if (!session || !this.#canReview()) return
    // The diff review hides the indicator in the update of its
    // transaction. When no review starts, the count can change.
    session.commit()
    this.#sync(session)
  }

  #discard = (): void => {
    const session = this.#session
    if (!session) return
    session.discard()
    this.#sync(session)
  }

  /// A review needs an editable view. During streaming, the streaming
  /// plugin does not let a review start.
  #canReview(): boolean {
    const { state } = this.#view
    return this.#view.editable && !streamingPluginKey.getState(state)?.active
  }

  #render(): void {
    const { state } = this.#view
    const busy =
      !!diffPluginKey.getState(state)?.active ||
      !!streamingPluginKey.getState(state)?.active
    const show = !!this.#session && this.#count > 0 && !busy
    const text = show ? this.#config.label(this.#count) : ''
    if (this.#text.textContent !== text) {
      this.#text.textContent = text
      this.#status.textContent = text
    }
    this.#panel.dataset.count = String(show ? this.#count : 0)
    const readOnly = !this.#view.editable
    if (this.#reviewBtn.hidden !== readOnly) this.#reviewBtn.hidden = readOnly
    if (show === this.#visible) return
    this.#visible = show
    this.#panel.dataset.show = show ? 'true' : 'false'
  }

  update(): void {
    this.#render()
  }

  destroy(): void {
    this.#offSession()
    this.#offEvents.forEach((off) => off())
    this.#offEvents = []
    this.#session = null
    this.#panel.remove()
    this.#status.remove()
  }
}
