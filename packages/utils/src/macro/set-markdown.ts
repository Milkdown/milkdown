import type { Ctx } from '@milkdown/ctx'
import type { DiffIgnoreAttrs } from '@milkdown/prose'
import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'
import type { EditorView } from '@milkdown/prose/view'

import {
  type MarkdownSourceMeta,
  type ParsedMarkdown,
  editorViewCtx,
  markdownSourceKey,
  sourceParserCtx,
  transactionOriginMeta,
} from '@milkdown/core'
import { computeDocDiff } from '@milkdown/prose'
import { Slice } from '@milkdown/prose/model'

/// Options for `setMarkdown`.
export interface SetMarkdownOptions {
  /// Whether the change can be undone. Default: `true`.
  addToHistory?: boolean
  /// Where the change comes from, such as `'agent'`. It is
  /// set as the `transactionOriginMeta` of the transaction. The values of
  /// `remoteOrigin` and `historyOrigin` have a meaning for plugins: do not
  /// use them for a change that is not in a shared document.
  origin?: string
  /// Attributes to leave out when the documents are compared, as a map of
  /// node type names to attribute names. A node that differs only in these
  /// attributes is kept as it is. Default: none.
  ignoreAttrs?: DiffIgnoreAttrs
  /// Wait for an IME composition to end before changing the document.
  /// Default: `true`.
  deferWhileComposing?: boolean
}

// How long to wait after a composition can have ended before the document
// is changed. See `deferUntilComposed`.
const composeEndDelay = 50

// How often to look whether a composition has ended without an event that
// says so. See `deferUntilComposed`.
const composePollInterval = 500

// The DOM events after which a composition can have ended. prosemirror-view
// ends a composition on `compositionend`, on a `keydown` or `beforeinput`
// that is no longer part of a composition (Safari ends one like that
// sometimes), and on `mousedown`, `touchstart` and `contextmenu`.
const composeEndEvents = [
  'compositionend',
  'keydown',
  'beforeinput',
  'mousedown',
  'touchstart',
  'contextmenu',
] as const

// The DOM event on the editor that tells the calls which wait for a
// composition to end that a later call was made. They drop themselves
// then.
const supersededEvent = 'milkdown-set-markdown-superseded'

/// Set the markdown content of the editor. It returns a function that runs
/// with the ctx, for `editor.action`.
///
/// ```typescript
/// editor.action(setMarkdown('# Hello', { origin: 'agent' }))
/// ```
///
/// Unlike `replaceAll`, it does not replace the whole document. It compares
/// the document with the one the markdown parses to, and changes only the
/// parts that differ, in a single transaction. The selection maps through
/// that transaction, so a cursor in a block that did not change stays where
/// it was, and the nodes that did not change stay the same objects: their
/// node views and decorations are kept. In the rare case where the changes
/// cannot be applied one by one, the whole document is replaced, as
/// `replaceAll` does. Either way the document ends up equal to the parsed
/// one, unless `ignoreAttrs` is given.
///
/// With `preserveSourceCtx` on, the editor also learns which markdown the
/// document stands for, so `getMarkdown` gives that markdown back. When
/// the document is already equal to the parsed one, the document stays as
/// it is and only that markdown is set, as `setMarkdownSource` does.
///
/// When the user is in the middle of an IME composition, the document is
/// not changed at once: changing it would break the composition. The
/// markdown is applied after the composition has ended, against the
/// document of that time, and replaces the composed text if the markdown
/// does not have it. A later call drops every call that still waits, so
/// only the last one is applied. Nothing is applied if the editor is
/// destroyed in the meantime. Set `deferWhileComposing` to `false` to
/// change the document at once anyway.
///
/// It returns `true` when the markdown was applied during the call, also
/// when nothing had to change. It returns `false` when the markdown waits
/// for a composition to end, or could not be parsed.
///
/// `@milkdown/plugin-listener` does not report a transaction that has
/// `addToHistory` set to `false` and no origin, nor one that a plugin
/// appends to it. With `addToHistory: false` and no `origin`, no `updated`
/// or `markdownUpdated` listener is called for this change, unless a plugin
/// appends a transaction that names an origin itself. To get the
/// report and still tell your own changes apart, set an `origin` and read
/// it from the info that the listeners get.
///
/// Plugins that change the document on their own still run after this
/// change, for example the one that keeps an empty paragraph at the end
/// or the one that aligns the cells of a table. Their changes are not part
/// of the markdown that was set. They do not run when `origin` is
/// `remoteOrigin` or `historyOrigin`.
export function setMarkdown(
  markdown: string,
  options: SetMarkdownOptions = {}
) {
  return (ctx: Ctx): boolean => {
    const view = ctx.get(editorViewCtx)

    // A call that still waits for a composition to end was made before
    // this one. It must not undo this one later, so only the last call
    // is ever applied.
    view.dom.dispatchEvent(new Event(supersededEvent))

    if (options.deferWhileComposing !== false && view.composing) {
      deferUntilComposed(view, () =>
        applyMarkdown(ctx, view, markdown, options)
      )
      return false
    }

    return applyMarkdown(ctx, view, markdown, options)
  }
}

// Apply `run` once the composition of `view` has ended and prosemirror-view
// has read the composed text into the document. All the state is in this
// closure. At most one call waits at a time: a later call drops it.
//
// prosemirror-view (`src/input.ts`) leaves a composition in its
// `compositionend` handler, `leaveComposition`: `view.composing` turns
// `false` at once, but the composed text is read from the DOM later.
// Pending DOM changes are flushed in a microtask, and
// `scheduleComposeEnd(view, 20)` runs `endComposition` 20ms later, which
// calls `domObserver.forceFlush()`. Some browsers deliver the last input
// of a composition only after `compositionend`. The `MutationObserver` of
// `DOMObserver` (`src/domobserver.ts`) reads it in its callback, or in
// some Safari cases after a 20ms `flushSoon`. A `keydown` or `beforeinput`
// that is not part of a composition ends it at once with
// `leaveComposition(view, true)`, and `mousedown`, `touchstart` and
// `contextmenu` call `endComposition` directly.
//
// The listeners here are added after the ones of prosemirror-view, so they
// run after them for the same event. Each of these events (re)starts a
// timer of `composeEndDelay` ms. It is longer than the 20ms timers above,
// so it fires after them, and every DOM change is in the document by
// then. If a new composition has started in the meantime,
// `view.composing` is `true` again and the next event starts the timer
// again.
//
// A composition can also end without such an event: on Android after 5s
// without input (`timeoutComposition`), or when a new state is set while
// marks are stored. A slow poll finds those and then waits the same delay.
//
// A later call drops this one, whether it is applied at once or waits
// itself, so the last call wins.
function deferUntilComposed(view: EditorView, run: () => void) {
  const dom = view.dom
  let timer: ReturnType<typeof setTimeout> | undefined
  let poll: ReturnType<typeof setTimeout> | undefined

  const cleanup = () => {
    clearTimeout(timer)
    clearTimeout(poll)
    composeEndEvents.forEach((type) => dom.removeEventListener(type, onEvent))
    dom.removeEventListener(supersededEvent, cleanup)
  }

  const check = () => {
    timer = undefined
    if (view.isDestroyed) return cleanup()
    if (view.composing) return
    cleanup()
    run()
  }

  function onEvent() {
    if (view.isDestroyed) return cleanup()
    clearTimeout(timer)
    timer = setTimeout(check, composeEndDelay)
  }

  const schedulePoll = () => {
    poll = setTimeout(() => {
      if (view.isDestroyed) return cleanup()
      if (!view.composing && timer === undefined) onEvent()
      schedulePoll()
    }, composePollInterval)
  }

  composeEndEvents.forEach((type) => dom.addEventListener(type, onEvent))
  dom.addEventListener(supersededEvent, cleanup)
  schedulePoll()
}

function applyMarkdown(
  ctx: Ctx,
  view: EditorView,
  markdown: string,
  options: SetMarkdownOptions
): boolean {
  let parsed: ParsedMarkdown
  try {
    parsed = ctx.get(sourceParserCtx)(markdown)
  } catch {
    // A parser throws for a node that no plugin can parse.
    return false
  }
  const { doc, source } = parsed
  if (!doc) return false

  const { state } = view
  const { ignoreAttrs } = options
  // Without source preservation nobody keeps a source, and the
  // transaction carries no source.
  const keepsSource = markdownSourceKey.getState(state) != null
  const withMeta = (tr: Transaction) => {
    if (keepsSource) {
      const meta: MarkdownSourceMeta = { source }
      tr.setMeta(markdownSourceKey, meta)
    }
    if (options.addToHistory === false) tr.setMeta('addToHistory', false)
    if (options.origin != null)
      tr.setMeta(transactionOriginMeta, options.origin)
    return tr
  }

  const changes = computeDocDiff(
    state.doc,
    doc,
    ignoreAttrs ? { ignoreAttrs } : undefined
  )

  if (changes.length === 0) {
    // The new text can be the same content in another form. Tell the
    // editor about it without changing the document.
    if (keepsSource)
      view.dispatch(
        state.tr
          .setMeta(markdownSourceKey, { source } satisfies MarkdownSourceMeta)
          .setMeta('addToHistory', false)
      )
    return true
  }

  const tr =
    applyChanges(state, doc, changes, ignoreAttrs) ??
    replaceDocument(state, doc)
  view.dispatch(withMeta(tr))
  return true
}

// Apply the changes from the last to the first, so the positions of the
// ones before stay valid. Returns `null` when that fails, or when the
// result is not the parsed document. With `ignoreAttrs`, a node keeps the
// attributes that are ignored, so the result is compared without them.
function applyChanges(
  state: EditorState,
  doc: Node,
  changes: ReturnType<typeof computeDocDiff>,
  ignoreAttrs: DiffIgnoreAttrs | undefined
): Transaction | null {
  try {
    const tr = state.tr
    for (let i = changes.length - 1; i >= 0; i--) {
      const change = changes[i]!
      tr.replace(change.fromA, change.toA, doc.slice(change.fromB, change.toB))
    }
    const matches = ignoreAttrs
      ? computeDocDiff(tr.doc, doc, { ignoreAttrs }).length === 0
      : tr.doc.eq(doc)
    return matches ? tr : null
  } catch {
    return null
  }
}

// Replace the whole document, as `replaceAll` does.
function replaceDocument(state: EditorState, doc: Node): Transaction {
  return state.tr.replace(
    0,
    state.doc.content.size,
    new Slice(doc.content, 0, 0)
  )
}
