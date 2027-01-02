import type { InputRule } from '../../inputrules'
import type { EditorState, TextSelection, Transaction } from '../../state'
import type { EditorView } from '../../view'

import { Plugin, PluginKey } from '../../state'
import { android, chrome } from '../browser'
import { rangeHasCodeMark, typedCharInCodeSpan } from './code-mark'

function run(
  view: EditorView,
  from: number,
  to: number,
  text: string,
  rules: InputRule[],
  plugin: Plugin
) {
  if (view.composing) return false
  const state = view.state
  const $from = state.doc.resolve(from)
  const inCodeNode = Boolean($from.parent.type.spec.code)
  const textBefore =
    $from.parent.textBetween(
      Math.max(0, $from.parentOffset - 500),
      $from.parentOffset,
      undefined,
      '\uFFFC'
    ) + text
  for (let _matcher of rules) {
    const matcher = _matcher as unknown as {
      match: RegExp
      handler: (
        state: EditorState,
        match: string[],
        from: number,
        to: number,
        text: string
      ) => Transaction
      undoable?: boolean
      inCode?: boolean | 'only'
      inCodeMark?: boolean
    }
    // The same barriers as `prosemirror-inputrules`: a rule runs in a code
    // node only when it sets `inCode`, and it stays out of a code mark when it
    // sets `inCodeMark: false`.
    const skipCodeMark = matcher.inCodeMark === false
    if (skipCodeMark && typedCharInCodeSpan(state, from, to)) continue
    if (inCodeNode ? !matcher.inCode : matcher.inCode === 'only') continue

    const match = matcher.match.exec(textBefore)
    if (!match || !match[0]) continue
    // A match inside the typed text starts after `from`, so its range is not
    // in the document. `prosemirror-inputrules` has the same check.
    if (match[0].length < text.length) continue

    const start = from - (match[0].length - text.length)
    if (skipCodeMark && rangeHasCodeMark(state, start, $from.pos)) continue

    const tr = matcher.handler(state, match, start, to, text)
    if (!tr) continue
    if (matcher.undoable !== false)
      tr.setMeta(plugin, { transform: tr, from, to, text })
    view.dispatch(tr)
    return true
  }
  return false
}

export const customInputRulesKey = new PluginKey('MILKDOWN_CUSTOM_INPUTRULES')
export function customInputRules({ rules }: { rules: InputRule[] }): Plugin {
  const plugin: Plugin = new Plugin({
    key: customInputRulesKey,
    isInputRules: true,

    state: {
      init() {
        return null
      },
      apply(this: typeof plugin, tr, prev) {
        const stored = tr.getMeta(this)
        if (stored) return stored
        return tr.selectionSet || tr.docChanged ? null : prev
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        return run(view, from, to, text, rules, plugin)
      },
      handleDOMEvents: {
        compositionend: (view) => {
          setTimeout(() => {
            const { $cursor } = view.state.selection as TextSelection
            if ($cursor) run(view, $cursor.pos, $cursor.pos, '', rules, plugin)
          })
          return false
        },
        keydown: (view, event) => {
          // On Chrome Android, prosemirror-view suppresses an Enter
          // keydown event, which avoids input corruption during
          // composition. It then handles Enter through DOM mutation
          // detection. That fallback fails with a custom node view such
          // as list-item-block, whose wrapper DOM hides the mutation
          // from the detection heuristics. This handler catches Enter
          // before the suppression and routes it through
          // `handleKeyDown`, so a keymap such as `splitListItem` runs.
          if (!(android && chrome && (event as KeyboardEvent).key === 'Enter'))
            return false
          if (view.composing) return false
          if (
            view.someProp('handleKeyDown', (f) =>
              f(view, event as KeyboardEvent)
            )
          ) {
            event.preventDefault()
            return true
          }
          return false
        },
      },
      handleKeyDown(view, event) {
        if (event.key !== 'Enter') return false
        const { $cursor } = view.state.selection as TextSelection
        if ($cursor)
          return run(view, $cursor.pos, $cursor.pos, '\n', rules, plugin)
        return false
      },
    },
  })
  return plugin
}
