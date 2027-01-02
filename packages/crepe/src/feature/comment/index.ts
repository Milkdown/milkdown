import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'
import type { AgentConfig } from '@milkdown/kit/plugin/agent'
import type {
  CommentAuthor,
  CommentStore,
  CommentThread,
} from '@milkdown/kit/plugin/comment'

import { ConfigReady } from '@milkdown/kit/core'
import { commentAgentTools } from '@milkdown/kit/plugin/agent-comment'
import {
  comment as commentPlugin,
  commentConfig,
  followCommentRange,
} from '@milkdown/kit/plugin/comment'
import { tooltipFactory } from '@milkdown/kit/plugin/tooltip'

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'
import type { CommentPopoverChrome } from './component'

import {
  crepeFeatureConfig,
  onCrepeLocale,
  useCrepeFeatures,
  useCrepeLocale,
} from '../../core/slice'
import { aiIcon as defaultAIIcon } from '../../icons'
import { withMeta } from '../../utils'
import { CrepeFeature } from '../index'
import { commentPopoverAPI } from './api'
import {
  CommentPopoverView,
  type ComposeAction,
  type ComposeRange,
} from './view'

export type { CommentPopoverAPI } from './api'
export { useCommentPopoverAPI } from './api'
export { commentIcon as defaultCommentIcon } from '../../icons'

/// The configuration of the comment feature.
export interface CommentFeatureConfig {
  /// The store of the threads. The default keeps them in memory, for
  /// this editor only. Give a store to keep the threads on a server or
  /// to share them between users. See `CommentStore` of
  /// `@milkdown/kit/plugin/comment`.
  store?: CommentStore

  /// The author of the comments that the user of this editor writes.
  author?: CommentAuthor

  /// The author of the comments that an agent session writes. The
  /// default is `{ id: 'agent', name: 'AI', kind: 'agent' }`.
  agentAuthor?: CommentAuthor

  /// `true` to mark the range of a resolved thread. The default is
  /// `false`.
  showResolved?: boolean

  /// The feature calls it after a change of the user removed the content
  /// of a thread. See `onDetach` of `commentConfig`.
  onDetach?: (thread: CommentThread) => void

  /// `false` to keep the comment tools out of an agent session of the AI
  /// feature. The default is `true`.
  agentTools?: boolean

  /// The icon of a comment of an agent, and of the button that sends a
  /// thread to the AI.
  aiIcon?: string
}

const commentPopover = tooltipFactory('CREPE_COMMENT')

withMeta(commentPopover[0], {
  displayName: 'Ctx<commentPopoverSpec>',
  group: 'Comment',
})

withMeta(commentPopover[1], {
  target: 'commentPopover',
  group: 'Comment',
})

function resolveChrome(
  config: CommentFeatureConfig | undefined,
  locale: CrepeLocale
): CommentPopoverChrome {
  return {
    aiIcon: config?.aiIcon ?? defaultAIIcon,
    placeholder: locale['comment.placeholder'],
    replyPlaceholder: locale['comment.replyPlaceholder'],
    addLabel: locale['comment.add'],
    replyLabel: locale['comment.reply'],
    resolveLabel: locale['comment.resolve'],
    reopenLabel: locale['comment.reopen'],
    cancelLabel: locale['comment.cancel'],
    askAILabel: locale['ai.ask'],
    threadLabel: locale['comment.thread'],
  }
}

function configurePopover(config?: CommentFeatureConfig) {
  return (ctx: Ctx) => {
    let popover: CommentPopoverView | null = null

    ctx.set(commentPopoverAPI.key, {
      compose: (from, to) => popover?.compose(from, to),
      open: (thread) => popover?.open(thread),
      close: () => popover?.close(),
    })

    const key = commentPopover.pluginKey()
    ctx.set(commentPopover.key, {
      // The range of a thread that a user writes. It follows the changes
      // of the document, as the range of a thread does.
      state: {
        init: (): ComposeRange => null,
        apply: (tr, value: ComposeRange, oldState): ComposeRange => {
          const action = tr.getMeta(key) as ComposeAction | undefined
          if (action) return action.compose
          if (!value || !tr.docChanged) return value
          return followCommentRange(tr, oldState.doc, value)
        },
      },
      props: {
        // A click on the mark of a thread opens the thread.
        handleClick: (view, pos) => {
          popover?.openAt(view, pos)
          return false
        },
      },
      view: (view) => {
        const created = new CommentPopoverView(
          ctx,
          view,
          key,
          resolveChrome(config, useCrepeLocale(ctx))
        )
        popover = created
        const offLocale = onCrepeLocale(ctx, (locale) => {
          created.setChrome(resolveChrome(config, locale))
        })
        return {
          update: created.update,
          destroy: () => {
            offLocale()
            created.destroy()
            if (popover === created) popover = null
          },
        }
      },
    })
  }
}

/// Add the comment tools to the agent sessions of the AI feature. It
/// waits for the configs of all features, so the order of the features
/// does not matter, and a `buildTools` of the host stays.
function agentTools(config?: CommentFeatureConfig): MilkdownPlugin {
  const plugin: MilkdownPlugin = (ctx) => async () => {
    await ctx.wait(ConfigReady)
    if (!useCrepeFeatures(ctx).get().includes(CrepeFeature.AI)) return
    // The string form keeps the agent plugin out of this bundle entry.
    ctx.update<AgentConfig, 'agentConfig'>('agentConfig', (prev) => ({
      ...prev,
      buildTools: (builder) => {
        // The session refuses a callback that returns a promise, so the
        // value of the callback of the host goes back to the session.
        const result = prev.buildTools?.(builder)
        for (const tool of commentAgentTools({ author: config?.agentAuthor }))
          if (!builder.has(tool.name)) builder.add(tool)
        return result
      },
    }))
  }
  return withMeta(plugin, {
    displayName: 'Config<commentAgentTools>',
    kind: 'Config',
    target: 'commentAgentTools',
    group: 'Comment',
  })
}

/// Comment threads on the document. It is opt-in:
///
/// ```ts
/// const crepe = new Crepe({
///   features: { [CrepeFeature.Comment]: true },
///   featureConfigs: {
///     [CrepeFeature.Comment]: { author: { id: 'u1', name: 'Mirone' } },
///   },
/// })
/// ```
///
/// The toolbar gets a button that adds a thread on the selection. A
/// click on the mark of a thread opens a popover with its comments, a
/// field for a reply and a button that resolves the thread.
///
/// With the AI feature, the popover has a button that sends the thread
/// to the AI as the instruction for its range, and an agent session
/// gets the tools that read and write comments.
export const comment: DefineFeature<CommentFeatureConfig> = (
  editor,
  config
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Comment))
    .config((ctx) => {
      ctx.update(commentConfig.key, (prev) => ({
        ...prev,
        ...(config?.store ? { store: config.store } : {}),
        ...(config?.author ? { author: config.author } : {}),
        ...(config?.onDetach ? { onDetach: config.onDetach } : {}),
        showResolved: config?.showResolved ?? prev.showResolved,
      }))
    })
    .use(commentPlugin)
    .config(configurePopover(config))
    .use(commentPopoverAPI)
    .use(commentPopover)
  if (config?.agentTools !== false) editor.use(agentTools(config))
}
