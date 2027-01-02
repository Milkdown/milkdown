import type { Ctx } from '@milkdown/kit/ctx'
import type { CommentThreadView } from '@milkdown/kit/plugin/comment'
import type {
  EditorState,
  PluginKey,
  PluginView,
} from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import {
  addCommentThread,
  commentConfig,
  commentThreadsAt,
  getCommentThreads,
  replyToCommentThread,
  setActiveCommentThreadCmd,
} from '@milkdown/kit/plugin/comment'
import { TooltipProvider } from '@milkdown/kit/plugin/tooltip'
import { posToDOMRect } from '@milkdown/kit/prose'
import { NodeSelection, TextSelection } from '@milkdown/kit/prose/state'
import { createApp, ref, shallowReactive, shallowRef, type App } from 'vue'

import type { CommentPopoverAPI } from './api'

import { useCrepeFeatures } from '../../core/slice'
import { CrepeFeature } from '../index'
import { CommentPopover, type CommentPopoverChrome } from './component'

/// Whether a new thread can be on `range`: the range is in the document
/// and has content.
function hasContent(state: EditorState, range: { from: number; to: number }) {
  const { from, to } = range
  if (from < 0 || to > state.doc.content.size || from >= to) return false
  return state.doc.textBetween(from, to, '\n', '\uFFFC').length > 0
}

/// What the popover shows: a new thread on a range, or a thread.
type Target = { type: 'compose' } | { type: 'thread'; id: string }

/// The range of the thread that a user writes, or `null`. It is the
/// state of the plugin of the popover, so that it follows the changes of
/// the document.
export type ComposeRange = { from: number; to: number } | null

/// The action that sets the range of the thread that a user writes.
export interface ComposeAction {
  compose: ComposeRange
}

/// The thread at `pos` that a click opens: of the threads that have a
/// mark there, the one with the smallest range.
export function threadAt(
  state: EditorState,
  pos: number,
  showResolved: boolean
): CommentThreadView | undefined {
  const size = ({ range }: CommentThreadView) =>
    range ? range.to - range.from : Infinity
  return commentThreadsAt(state, pos)
    .filter(({ thread }) => showResolved || !thread.resolved)
    .sort((a, b) => size(a) - size(b))[0]
}

export class CommentPopoverView implements PluginView, CommentPopoverAPI {
  #content: HTMLElement
  #provider: TooltipProvider
  #app: App
  #chrome: CommentPopoverChrome
  #thread = shallowRef<CommentThreadView['thread'] | null>(null)
  #resetSignal = ref(0)
  #canAskAI = ref(false)
  #target: Target | null = null

  constructor(
    readonly ctx: Ctx,
    view: EditorView,
    /// The key of the plugin of the popover. See `ComposeRange`.
    readonly key: PluginKey,
    chrome: CommentPopoverChrome
  ) {
    this.#chrome = shallowReactive(chrome)
    const content = document.createElement('div')
    content.className = 'milkdown-comment-popover'
    this.#content = content

    this.#app = createApp(CommentPopover, {
      thread: this.#thread,
      resetSignal: this.#resetSignal,
      canAskAI: this.#canAskAI,
      chrome: this.#chrome,
      onSubmit: this.#onSubmit,
      onResolve: this.#onResolve,
      onAskAI: this.#onAskAI,
      onCancel: this.close,
    })
    this.#app.mount(content)

    this.#provider = new TooltipProvider({
      content,
      debounce: 0,
      offset: 10,
      shouldShow: () => this.#target !== null,
      floatingUIOptions: { placement: 'bottom-start' },
    })
    this.#provider.update(view)
  }

  /// The range of the target in the document, or `null` when the target
  /// is a thread that is detached or not in the editor.
  #rangeOf(state: EditorState, target: Target) {
    if (target.type === 'compose')
      return (this.key.getState(state) as ComposeRange) ?? null
    return (
      getCommentThreads(state).find(({ thread }) => thread.id === target.id)
        ?.range ?? null
    )
  }

  /// `focus` moves the focus to the field of the popover.
  #show(target: Target, focus = true) {
    const view = this.ctx.get(editorViewCtx)
    if (!this.#rangeOf(view.state, target)) return
    this.#target = target
    this.#resetSignal.value++
    this.#sync(view.state)
    // The command dispatches a transaction, and `update` can close the
    // popover for it.
    this.#setActive(target.type === 'thread' ? target.id : null)
    if (this.#target !== target) return
    this.#place(view)
    if (!focus) return
    requestAnimationFrame(() => {
      this.#content.querySelector('textarea')?.focus({ preventScroll: true })
    })
  }

  /// Put the popover at the range of its target. `update` of the
  /// provider puts it at the selection, which can be at another place.
  #place(view: EditorView) {
    this.#provider.show(
      {
        getBoundingClientRect: () => {
          const range = this.#target && this.#rangeOf(view.state, this.#target)
          const { from, to } = range ?? view.state.selection
          return posToDOMRect(view, from, to)
        },
      },
      view
    )
  }

  /// Read the thread of the target from the state, and whether the AI
  /// can take it.
  #sync(state: EditorState) {
    const target = this.#target
    const found =
      target?.type === 'thread'
        ? getCommentThreads(state).find(({ thread }) => thread.id === target.id)
        : undefined
    this.#thread.value = found?.thread ?? null
    this.#canAskAI.value = !!found?.range && this.#hasAI()
  }

  #hasAI(): boolean {
    if (!useCrepeFeatures(this.ctx).get().includes(CrepeFeature.AI))
      return false
    if (!this.ctx.get(editorViewCtx).editable) return false
    // The slice is there only with the AI feature.
    const config = this.ctx.get<{ provider?: unknown }, 'aiProviderConfig'>(
      'aiProviderConfig'
    )
    return !!config.provider
  }

  #setActive(id: string | null) {
    this.ctx.get(commandsCtx).call(setActiveCommentThreadCmd.key, id)
  }

  #onSubmit = (body: string) => {
    const target = this.#target
    if (!target) return
    if (target.type === 'thread') {
      replyToCommentThread(this.ctx, { thread: target.id, body })
      return
    }
    const range = this.#rangeOf(this.ctx.get(editorViewCtx).state, target)
    const thread = range && addCommentThread(this.ctx, { body, range })
    // The popover stays open, on the new thread.
    if (thread) this.#show({ type: 'thread', id: thread.id })
    else this.close()
  }

  #onResolve = () => {
    const target = this.#target
    const thread = this.#thread.value
    if (target?.type !== 'thread' || !thread) return
    const { store } = this.ctx.get(commentConfig.key)
    // A resolved thread opens again, and its popover stays.
    if (thread.resolved) {
      store.setResolved(target.id, false)
      return
    }
    this.close()
    store.setResolved(target.id, true)
  }

  #onAskAI = () => {
    const target = this.#target
    const thread = this.#thread.value
    if (target?.type !== 'thread' || !thread) return
    const view = this.ctx.get(editorViewCtx)
    const range = this.#rangeOf(view.state, target)
    if (!range || !view.editable) return

    // The AI works on the selection, so the range of the thread becomes
    // the selection. The comments of the thread are the instruction.
    const instruction = thread.comments.map(({ body }) => body).join('\n\n')
    const { doc } = view.state
    const selection =
      thread.anchor.type === 'node'
        ? NodeSelection.create(doc, range.from)
        : // The range of a thread on a full block starts and ends
          // outside the text of the block.
          TextSelection.between(doc.resolve(range.from), doc.resolve(range.to))
    view.dispatch(view.state.tr.setSelection(selection))
    view.focus()
    // The string form of the key keeps the AI feature out of this
    // bundle entry. The command is there only with the AI feature.
    const ran = this.ctx.get(commandsCtx).call('RunAI', { instruction })
    // The AI does not take the request when it has another one. Then
    // the popover stays, with the text that the user wrote in it.
    if (ran) this.close()
  }

  compose = (from: number, to: number) => {
    const view = this.ctx.get(editorViewCtx)
    // A thread needs content. See `addCommentThread`.
    if (!hasContent(view.state, { from, to })) return
    const action: ComposeAction = { compose: { from, to } }
    view.dispatch(view.state.tr.setMeta(this.key, action))
    this.#show({ type: 'compose' })
  }

  open = (thread: string) => {
    this.#show({ type: 'thread', id: thread })
  }

  close = () => {
    if (!this.#target) return
    const wasThread = this.#target.type === 'thread'
    this.#target = null
    this.#thread.value = null
    this.#provider.hide()
    if (wasThread) this.#setActive(null)
    // Give the focus back to the editor only when the popover had it.
    const root = this.#content.getRootNode() as Document | ShadowRoot
    if (this.#content.contains(root.activeElement))
      this.ctx.get(editorViewCtx).dom.focus({ preventScroll: true })
  }

  /// Open the thread at `pos`, when a thread has a mark there. The focus
  /// stays in the editor: a user also clicks in the text of a thread to
  /// change that text.
  openAt = (view: EditorView, pos: number) => {
    const { showResolved } = this.ctx.get(commentConfig.key)
    const found = threadAt(view.state, pos, showResolved)
    if (!found) return
    if (this.#target?.type === 'thread' && this.#target.id === found.thread.id)
      return
    this.#show({ type: 'thread', id: found.thread.id }, false)
  }

  update = (view: EditorView, prevState?: EditorState) => {
    const target = this.#target
    if (!target) return
    const range = this.#rangeOf(view.state, target)
    const { selection } = view.state
    // A thread that was removed or detached has no popover, and a
    // range with no content has none.
    const gone =
      !range ||
      (target.type === 'thread' &&
        !getCommentThreads(view.state).some(
          ({ thread }) => thread.id === target.id
        ))
    // The popover goes with its range: it closes when the user moves
    // the selection to a place outside the range. A change of the
    // document, for example of a peer, also moves the positions of the
    // selection, so only a transaction that keeps the document counts.
    const moved =
      !!prevState &&
      prevState.doc === view.state.doc &&
      !prevState.selection.eq(selection) &&
      !!range &&
      (selection.from < range.from || selection.to > range.to)
    if (gone || moved) {
      this.close()
      return
    }
    this.#sync(view.state)
    this.#place(view)
  }

  /// Set the texts of the popover again, when the locale changes.
  setChrome = (chrome: CommentPopoverChrome) => {
    Object.assign(this.#chrome, chrome)
  }

  destroy = () => {
    this.#app.unmount()
    this.#provider.destroy()
    this.#content.remove()
  }
}
