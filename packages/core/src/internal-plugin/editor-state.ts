import type { MilkdownPlugin, TimerType } from '@milkdown/ctx'
import type { Schema } from '@milkdown/prose/model'
import type { JSONRecord, Parser } from '@milkdown/transformer'

import { createSlice, createTimer } from '@milkdown/ctx'
import { docTypeError } from '@milkdown/exception'
import {
  createDOMSerializer,
  customInputRules as createInputRules,
} from '@milkdown/prose'
import { keymap as createKeymap } from '@milkdown/prose/keymap'
import { DOMParser, Node } from '@milkdown/prose/model'
import { EditorState, Plugin, PluginKey } from '@milkdown/prose/state'

import { parsedSourcesCtx, withMeta } from '../__internal__'
import { editorStateCtx, inputRulesCtx, prosePluginsCtx } from './atoms'
import { CommandsReady } from './commands'
import {
  editorHistoryCtx,
  HistoryLocks,
  historyLocksCtx,
} from './editor-history'
import { keymapCtx, KeymapReady } from './keymap'
import {
  createMarkdownSourcePlugin,
  preserveSourceCtx,
  sourceParserCtx,
} from './markdown-source'
import { ParserReady } from './parser'
import { schemaCtx } from './schema'
import { SerializerReady } from './serializer'

/// @internal
export type DefaultValue =
  | string
  | { type: 'html'; dom: HTMLElement }
  | { type: 'json'; value: JSONRecord }
type StateOptions = Parameters<typeof EditorState.create>[0]
type StateOptionsOverride = (prev: StateOptions) => StateOptions

/// A slice which contains the default value of the editor.
/// Can be markdown string, html string or json.
export const defaultValueCtx = createSlice('' as DefaultValue, 'defaultValue')

/// A slice which contains the options which is used to create the editor state.
export const editorStateOptionsCtx = createSlice<StateOptionsOverride>(
  (x) => x,
  'stateOptions'
)

/// A slice that holds the timers to wait for before the plugin runs. It
/// defaults to `[ParserReady, SerializerReady, CommandsReady]`.
export const editorStateTimerCtx = createSlice(
  [] as TimerType[],
  'editorStateTimer'
)

/// The timer which will be resolved when the editor state plugin is ready.
export const EditorStateReady = createTimer('EditorStateReady')

/// @internal
export function getDoc(
  defaultValue: DefaultValue,
  parser: Parser,
  schema: Schema
) {
  if (typeof defaultValue === 'string') return parser(defaultValue)

  if (defaultValue.type === 'html')
    return DOMParser.fromSchema(schema).parse(defaultValue.dom)

  if (defaultValue.type === 'json')
    return Node.fromJSON(schema, defaultValue.value)

  throw docTypeError(defaultValue)
}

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
