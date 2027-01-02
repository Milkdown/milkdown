import type { CommentThread } from '@milkdown/kit/plugin/comment'

import { Icon } from '@milkdown/kit/component'
import {
  defineComponent,
  Fragment,
  h,
  ref,
  watch,
  type Ref,
  type ShallowRef,
} from 'vue'

import { keepAlive } from '../../utils/keep-alive'
import { pressHandlers } from '../../utils/press'

keepAlive(h, Fragment)

/// The icons and the texts of the popover.
export interface CommentPopoverChrome {
  aiIcon: string
  placeholder: string
  replyPlaceholder: string
  addLabel: string
  replyLabel: string
  resolveLabel: string
  reopenLabel: string
  cancelLabel: string
  askAILabel: string
  threadLabel: string
}

type CommentPopoverProps = {
  /// The thread of the popover, or `null` while a user writes the first
  /// comment of a new thread.
  thread: ShallowRef<CommentThread | null>
  /// Each change clears the field.
  resetSignal: Ref<number>
  /// `true` when the thread can go to the AI.
  canAskAI: Ref<boolean>
  chrome: CommentPopoverChrome
  onSubmit: (body: string) => void
  onResolve: () => void
  onAskAI: () => void
  onCancel: () => void
}

export const CommentPopover = defineComponent<CommentPopoverProps>({
  props: {
    thread: { type: Object, required: true },
    resetSignal: { type: Object, required: true },
    canAskAI: { type: Object, required: true },
    chrome: { type: Object, required: true },
    onSubmit: { type: Function, required: true },
    onResolve: { type: Function, required: true },
    onAskAI: { type: Function, required: true },
    onCancel: { type: Function, required: true },
  },
  setup(props) {
    const body = ref('')
    // The field is cleared at once. A later clear would remove text
    // that the user typed right after the popover opened.
    watch(
      props.resetSignal,
      () => {
        body.value = ''
      },
      { flush: 'sync' }
    )

    const submit = () => {
      if (!body.value.trim()) return
      props.onSubmit(body.value)
      body.value = ''
    }

    const onKeydown = (e: KeyboardEvent) => {
      // An input method uses Enter to confirm a composition.
      if (e.isComposing) return
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        submit()
      }
    }

    // The Escape key closes the popover from each control in it.
    const onEscape = (e: KeyboardEvent) => {
      if (e.isComposing || e.key !== 'Escape') return
      e.preventDefault()
      props.onCancel()
    }

    return () => {
      const { chrome } = props
      const thread = props.thread.value
      return (
        <div
          class="comment-popover"
          role="dialog"
          aria-label={chrome.threadLabel}
          onKeydown={onEscape}
        >
          {thread && thread.comments.length > 0 && (
            <ul class="comment-list">
              {thread.comments.map((comment) => (
                <li
                  key={comment.id}
                  class="comment-item"
                  data-author-kind={comment.author.kind ?? 'user'}
                >
                  <div class="comment-author">
                    {comment.author.kind === 'agent' && (
                      <Icon class="comment-author-icon" icon={chrome.aiIcon} />
                    )}
                    <span>{comment.author.name}</span>
                  </div>
                  <div class="comment-body">{comment.body}</div>
                </li>
              ))}
            </ul>
          )}
          <textarea
            class="comment-input"
            rows={1}
            value={body.value}
            placeholder={thread ? chrome.replyPlaceholder : chrome.placeholder}
            aria-label={thread ? chrome.replyLabel : chrome.addLabel}
            onInput={(e) => {
              body.value = (e.target as HTMLTextAreaElement).value
            }}
            onKeydown={onKeydown}
          />
          <div class="comment-actions">
            {thread && props.canAskAI.value && (
              <button
                type="button"
                class="comment-button"
                data-comment-action="ask-ai"
                {...pressHandlers(props.onAskAI)}
              >
                <Icon icon={chrome.aiIcon} />
                {chrome.askAILabel}
              </button>
            )}
            <span class="comment-actions-space" />
            {thread ? (
              <button
                type="button"
                class="comment-button"
                data-comment-action={thread.resolved ? 'reopen' : 'resolve'}
                {...pressHandlers(props.onResolve)}
              >
                {thread.resolved ? chrome.reopenLabel : chrome.resolveLabel}
              </button>
            ) : (
              <button
                type="button"
                class="comment-button"
                data-comment-action="cancel"
                {...pressHandlers(props.onCancel)}
              >
                {chrome.cancelLabel}
              </button>
            )}
            <button
              type="button"
              class="comment-button primary"
              data-comment-action="submit"
              disabled={!body.value.trim()}
              {...pressHandlers(submit)}
            >
              {thread ? chrome.replyLabel : chrome.addLabel}
            </button>
          </div>
        </div>
      )
    }
  },
})
