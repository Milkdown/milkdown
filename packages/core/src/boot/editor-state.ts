import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  createDOMSerializer,
  customInputRules as createInputRules,
} from '@milkdown/prose'
import { keymap as createKeymap } from '@milkdown/prose/keymap'
import { EditorState, Plugin, PluginKey } from '@milkdown/prose/state'

import {
  batch,
  closeRegistry,
  parsedSourcesCtx,
  withMeta,
} from '../__internal__'
import {
  defaultValueCtx,
  editorStateOptionsCtx,
  preserveSourceCtx,
} from '../config'
import {
  editorHistoryCtx,
  HistoryLocks,
  historyLocksCtx,
} from '../protocol/editor-history'
import { createMarkdownSourcePlugin } from '../protocol/markdown-source'
import {
  inputRulesCtx,
  leadingProsePluginsCtx,
  prosePluginsCtx,
  suppressedProsePluginsCtx,
} from '../registry'
import {
  type EditorStateManager,
  editorStateCtx,
  editorStateManagerCtx,
  editorViewCtx,
  getDoc,
  keymapCtx,
  schemaCtx,
  sourceParserCtx,
} from '../service'
import {
  CommandsReady,
  EditorStateReady,
  editorStateTimerCtx,
  KeymapReady,
  ParserReady,
  SerializerReady,
} from './timers'

const key = new PluginKey('MILKDOWN_STATE_TRACKER')

type StateOptions = Parameters<typeof EditorState.create>[0]

/// The editor state plugin. This plugin will create a prosemirror editor state.
///
/// This plugin waits for the parser plugin, serializer plugin and commands
/// plugin.
export const editorState: MilkdownPlugin = (ctx) => {
  ctx
    .inject(defaultValueCtx, '')
    .inject(editorStateCtx)
    .inject(editorStateManagerCtx)
    .inject(suppressedProsePluginsCtx, [])
    .inject(leadingProsePluginsCtx, [])
    .inject(editorStateOptionsCtx, (x) => x)
    .inject(editorHistoryCtx, null)
    .inject(historyLocksCtx, new HistoryLocks())
    .inject(editorStateTimerCtx, [
      ParserReady,
      SerializerReady,
      CommandsReady,
      KeymapReady,
    ])
    .record(EditorStateReady)

  return async () => {
    await ctx.waitTimers(editorStateTimerCtx)

    const schema = ctx.get(schemaCtx)
    const defaultValue = ctx.get(defaultValueCtx)
    // Markdown goes through the source parser, so the editor knows the
    // source of the document even when a plugin replaced the parser.
    const sourceParser = ctx.get(sourceParserCtx)
    const doc = getDoc(defaultValue, (text) => sourceParser(text).doc, schema)
    const km = ctx.get(keymapCtx)
    const disposeBaseKeymap = km.addBaseKeymap()

    // After the editor is destroyed, a transaction can still come to a
    // state of the editor. Nothing is written to the ctx then.
    let destroyed = false

    // The plugins of the editor itself. Each one is made one time, so its
    // state field stays when the list is built again.
    //
    // The source plugin goes first, so every other plugin can read the
    // markdown source in its own `init`.
    const first = ctx.get(preserveSourceCtx)
      ? [createMarkdownSourcePlugin(ctx.get(parsedSourcesCtx))]
      : []
    const tracker = new Plugin({
      key,
      state: {
        init: () => {
          // do nothing
        },
        apply: (_tr, _value, _oldState, newState) => {
          if (!destroyed) ctx.set(editorStateCtx, newState)
        },
      },
    })
    let inputRules = createInputRules({ rules: ctx.get(inputRulesCtx) })
    const keymap = createKeymap(km.build())
    // The defaults of the view. Last: prosemirror-view takes an attribute,
    // and the clipboard serializer, from the first prop that sets it, so
    // any other plugin or the view options win over these defaults, also
    // after they are removed again.
    const defaults = new Plugin({
      props: {
        // The editable area is a textbox of many lines: Enter inserts one.
        attributes: { 'aria-multiline': 'true' },
        clipboardSerializer: createDOMSerializer(schema),
      },
    })

    // The state does not have the last change of a registry yet.
    let stale = false

    // The one place that knows the order of the plugins of the state.
    const assemble = (): Plugin[] => {
      const suppressed = ctx.get(suppressedProsePluginsCtx)
      return [
        ...first,
        ...ctx.get(leadingProsePluginsCtx),
        ...ctx
          .get(prosePluginsCtx)
          .filter((plugin) => !suppressed.includes(plugin)),
        tracker,
        inputRules,
        keymap,
        defaults,
      ]
    }
    // The override of the user is the last step, also when the list is
    // built again. It gets the full list.
    const override = (options: StateOptions): StateOptions =>
      ctx.get(editorStateOptionsCtx)(options)
    const currentView = () => {
      if (!ctx.isInjected(editorViewCtx)) return undefined
      const slice = ctx.use(editorViewCtx)
      return slice.hasValue ? slice.get() : undefined
    }

    const manager: EditorStateManager = {
      get: () => currentView()?.state ?? ctx.get(editorStateCtx),
      create: (doc, options) =>
        EditorState.create(
          override({
            schema,
            doc,
            ...(options?.selection ? { selection: options.selection } : {}),
            plugins: assemble(),
          })
        ),
      replace: (state) => {
        const view = currentView()
        if (!view) {
          ctx.set(editorStateCtx, state)
          return
        }
        try {
          view.updateState(state)
        } finally {
          // The view has the new state also when a plugin view throws.
          ctx.set(editorStateCtx, view.state)
        }
      },
      reconfigure: (options) => {
        stale = false
        const current = manager.get()
        const plugins =
          override({
            schema,
            doc: current.doc,
            selection: current.selection,
            storedMarks: current.storedMarks,
            plugins: assemble(),
          }).plugins ?? []
        const reset = options?.reset ?? []
        // `reconfigure` keeps the state field of a key that is in the old
        // and in the new list. So the keys to reset go out first. They go
        // out of the list that the state has: a plugin that is new must
        // not start its field in a state without the fields to reset.
        const base = reset.length
          ? current.reconfigure({
              plugins: current.plugins.filter(
                (plugin) => !plugin.spec.key || !reset.includes(plugin.spec.key)
              ),
            })
          : current
        manager.replace(base.reconfigure({ plugins }))
      },
    }
    ctx.set(editorStateManagerCtx, manager)

    ctx.set(editorStateCtx, manager.create(doc))

    // The registries of the state are read by now. A plugin or an input
    // rule that comes later goes into the state in the next microtask,
    // one time for all the changes of that time. Code that calls
    // `reconfigure` itself after its change causes no second one.
    const apply = batch(
      () => manager.reconfigure(),
      () => destroyed || !stale
    )
    const late = () => {
      stale = true
      apply()
    }
    const open = [
      closeRegistry(ctx, leadingProsePluginsCtx, late),
      closeRegistry(ctx, prosePluginsCtx, late),
      closeRegistry(ctx, inputRulesCtx, () => {
        inputRules = createInputRules({ rules: ctx.get(inputRulesCtx) })
        late()
      }),
      ctx.use(suppressedProsePluginsCtx).on(late),
    ]

    ctx.done(EditorStateReady)

    return () => {
      destroyed = true
      open.forEach((fn) => fn())
      disposeBaseKeymap()
      ctx
        .remove(defaultValueCtx)
        .remove(editorStateCtx)
        .remove(editorStateManagerCtx)
        .remove(suppressedProsePluginsCtx)
        .remove(leadingProsePluginsCtx)
        .remove(editorStateOptionsCtx)
        .remove(editorHistoryCtx)
        .remove(historyLocksCtx)
        .remove(editorStateTimerCtx)
        .clearTimer(EditorStateReady)
    }
  }
}

withMeta(editorState, {
  displayName: 'EditorState',
})
