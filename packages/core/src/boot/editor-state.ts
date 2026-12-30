import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  createDOMSerializer,
  customInputRules as createInputRules,
} from '@milkdown/prose'
import { keymap as createKeymap } from '@milkdown/prose/keymap'
import { EditorState, Plugin, PluginKey } from '@milkdown/prose/state'

import { parsedSourcesCtx, withMeta } from '../__internal__'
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
import { inputRulesCtx, prosePluginsCtx } from '../registry'
import {
  editorStateCtx,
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

/// The editor state plugin. This plugin will create a prosemirror editor state.
///
/// This plugin waits for the parser plugin, serializer plugin and commands
/// plugin.
export const editorState: MilkdownPlugin = (ctx) => {
  ctx
    .inject(defaultValueCtx, '')
    .inject(editorStateCtx, {} as EditorState)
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
    const rules = ctx.get(inputRulesCtx)
    const optionsOverride = ctx.get(editorStateOptionsCtx)
    const prosePlugins = ctx.get(prosePluginsCtx)
    const defaultValue = ctx.get(defaultValueCtx)
    // Markdown goes through the source parser, so the editor knows the
    // source of the document even when a plugin replaced the parser.
    const sourceParser = ctx.get(sourceParserCtx)
    const doc = getDoc(defaultValue, (text) => sourceParser(text).doc, schema)
    const km = ctx.get(keymapCtx)
    const disposeBaseKeymap = km.addBaseKeymap()

    const plugins = [
      // The source plugin goes first, so every other plugin can read the
      // markdown source in its own `init`.
      ...(ctx.get(preserveSourceCtx)
        ? [createMarkdownSourcePlugin(ctx.get(parsedSourcesCtx))]
        : []),
      ...prosePlugins,
      new Plugin({
        key,
        state: {
          init: () => {
            // do nothing
          },
          apply: (_tr, _value, _oldState, newState) => {
            ctx.set(editorStateCtx, newState)
          },
        },
      }),
      createInputRules({ rules }),
      createKeymap(km.build()),
      // The defaults of the view. Last: prosemirror-view takes an attribute,
      // and the clipboard serializer, from the first prop that sets it, so
      // any other plugin or the view options win over these defaults, also
      // after they are removed again.
      new Plugin({
        props: {
          // The editable area is a textbox of many lines: Enter inserts one.
          attributes: { 'aria-multiline': 'true' },
          clipboardSerializer: createDOMSerializer(schema),
        },
      }),
    ]

    ctx.set(prosePluginsCtx, plugins)

    const options = optionsOverride({
      schema,
      doc,
      plugins,
    })

    const state = EditorState.create(options)
    ctx.set(editorStateCtx, state)
    ctx.done(EditorStateReady)

    return () => {
      disposeBaseKeymap()
      ctx
        .remove(defaultValueCtx)
        .remove(editorStateCtx)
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
