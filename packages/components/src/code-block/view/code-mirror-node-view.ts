import type { Extension, Line, SelectionRange } from '@codemirror/state'
import type { EditorHistory } from '@milkdown/core'
import type { Node } from '@milkdown/prose/model'
import type { EditorView, NodeView } from '@milkdown/prose/view'

import { Compartment, EditorState } from '@codemirror/state'
import {
  EditorView as CodeMirror,
  type KeyBinding,
  type ViewUpdate,
  keymap as cmKeymap,
  drawSelection,
} from '@codemirror/view'
import { exitCode } from '@milkdown/prose/commands'
import { TextSelection } from '@milkdown/prose/state'

const visibilityCallbacks = new WeakMap<
  Element,
  (isIntersecting: boolean) => void
>()

let sharedObserver: IntersectionObserver | null = null

function getSharedObserver(): IntersectionObserver {
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const callback = visibilityCallbacks.get(entry.target)
          callback?.(entry.isIntersecting)
        }
      },
      { rootMargin: '200px' }
    )
  }
  return sharedObserver
}

/// Report an error without throwing it at the caller. `reportError` still
/// reaches global error handlers and error monitoring.
export function reportCodeMirrorError(error: unknown) {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(error)
  } else {
    console.error(error)
  }
}

/// A watcher of the CodeMirror extensions. It calls `onChange` with the new
/// extensions and returns a function that stops watching.
export type CodeMirrorExtensionsWatcher = (
  onChange: (extensions: Extension[]) => void
) => () => void

/// The node view of a node that holds code, edited in CodeMirror. It keeps
/// the text and the selection of CodeMirror and of ProseMirror in step,
/// leaves the editor with the arrow keys and `Mod-Enter`, and gives undo
/// and redo to the history of ProseMirror.
///
/// CodeMirror is created only when the node is close to the screen, and
/// torn down a while after it leaves it. A placeholder with the text is
/// shown in the meantime.
///
/// A subclass mounts its own UI around `cm.dom` in `mount`, and calls
/// `start` at the end of its constructor.
export abstract class CodeMirrorNodeView implements NodeView {
  /// Delay before tearing down an off-screen CodeMirror instance.
  static TEARDOWN_DELAY = 5000

  dom: HTMLElement
  cm!: CodeMirror

  /// Whether CodeMirror is created.
  protected initialized = false
  /// Whether a change from ProseMirror is being written to CodeMirror.
  protected updating = false
  /// The compartment of the language of the code.
  protected readonly languageConf = new Compartment()

  /// The extensions of the last failed initialization.
  private failedExtensions: Extension[] | null = null
  private nodeSelected = false
  private teardownTimer: ReturnType<typeof setTimeout> | null = null
  private readonly readOnlyConf = new Compartment()
  private readonly extensionsConf = new Compartment()
  private extensions: Extension[]
  private disposeExtensionsWatcher?: () => void
  /// The placeholder, while it stands in for CodeMirror.
  private placeholder: HTMLElement | null = null

  /// The class of the placeholder that stands in for CodeMirror.
  protected abstract readonly placeholderClass: string

  constructor(
    public node: Node,
    public view: EditorView,
    public getPos: () => number | undefined,
    extensions: Extension[],
    /// Get the undo history of the editor: the value of `editorHistoryCtx`.
    private readonly getHistory: () => EditorHistory | null,
    watchExtensions?: CodeMirrorExtensionsWatcher
  ) {
    this.extensions = extensions
    this.disposeExtensionsWatcher = watchExtensions?.(this.onExtensionsChange)
    this.dom = document.createElement('div')
  }

  /// Mount the UI of the node. `cm.dom` is ready and the placeholder is
  /// gone. It can throw: the node then stays a placeholder, and `unmount`
  /// is not called. So before it throws, it must undo what it did.
  protected abstract mount(): void

  /// Unmount what `mount` mounted.
  protected abstract unmount(): void

  /// Called after CodeMirror is created. An error that it throws is
  /// reported, and the node stays initialized.
  protected afterInit(): void {}

  /// Called when the node is selected as a node, or not anymore.
  protected onSelect(_selected: boolean): void {}

  /// Called with the new node in `update`, before it is written to
  /// CodeMirror.
  protected onNodeUpdate(_node: Node): void {}

  /// The element that holds the placeholder.
  protected placeholderHost(): HTMLElement {
    return this.dom
  }

  /// Render the placeholder and start to watch whether the node is close
  /// to the screen. Call it at the end of the constructor.
  protected start() {
    this.renderPlaceholder()

    visibilityCallbacks.set(this.dom, (isIntersecting) => {
      if (isIntersecting) {
        this.cancelTeardown()
        this.initializeCodeMirror()
      } else if (this.initialized) {
        this.scheduleTeardown()
      }
    })
    getSharedObserver().observe(this.dom)
  }

  private renderPlaceholder() {
    const host = this.placeholderHost()
    while (host.firstChild) {
      host.removeChild(host.firstChild)
    }
    const pre = document.createElement('pre')
    pre.className = this.placeholderClass
    const code = document.createElement('code')
    code.textContent = this.node.textContent
    pre.appendChild(code)
    host.appendChild(pre)
    this.placeholder = pre
  }

  /// Create the CodeMirror instance and mount the UI.
  /// Returns `false` when it fails. The node then stays an uninitialized
  /// placeholder. It tries again only after the extensions change, because
  /// the same extensions would fail the same way.
  protected initializeCodeMirror(): boolean {
    if (this.initialized) return true
    if (this.failedExtensions === this.extensions) return false

    let cm: CodeMirror | undefined
    try {
      cm = new CodeMirror({
        doc: this.node.textContent,
        root: this.view.root,
        extensions: [
          this.readOnlyConf.of(EditorState.readOnly.of(!this.view.editable)),
          drawSelection(),
          cmKeymap.of(this.codeMirrorKeymap()),
          this.languageConf.of([]),
          // Block a user edit when the editor is not editable. An update
          // synced from ProseMirror always passes.
          EditorState.changeFilter.of(
            () => this.view.editable || this.updating
          ),
          this.extensionsConf.of(this.extensions),
          CodeMirror.updateListener.of(this.forwardUpdate),
        ],
      })
      this.cm = cm

      this.placeholder?.remove()
      this.placeholder = null

      this.mount()
      this.releaseHeight()
    } catch (error) {
      // Don't rethrow. The caller can be ProseMirror in the middle of a
      // state update, or the shared intersection observer, which would
      // skip the other nodes.
      cm?.destroy()
      this.renderPlaceholder()
      this.failedExtensions = this.extensions
      reportCodeMirrorError(error)
      return false
    }

    // Set only after a full success, so that `destroy` and
    // `teardownCodeMirror` can trust `cm` and the UI.
    this.initialized = true
    this.failedExtensions = null
    try {
      this.afterInit()
    } catch (error) {
      // The UI is mounted and it works. The caller is the same as above.
      reportCodeMirrorError(error)
    }
    return true
  }

  private teardownCodeMirror() {
    if (!this.initialized) return
    // Don't tear down if the user is focused on this node
    if (this.cm.hasFocus || this.nodeSelected) return

    const { height } = this.dom.getBoundingClientRect()

    this.unmount()
    this.cm.destroy()
    this.initialized = false

    this.renderPlaceholder()
    this.holdHeight(height)
  }

  /// Keep the height of the torn down node, so that the document does not
  /// jump when the placeholder is shorter or taller than the UI.
  private holdHeight(height: number) {
    if (height <= 0) return
    this.dom.style.boxSizing = 'border-box'
    this.dom.style.minHeight = `${height}px`
  }

  private releaseHeight() {
    this.dom.style.removeProperty('box-sizing')
    this.dom.style.removeProperty('min-height')
  }

  private scheduleTeardown() {
    this.cancelTeardown()
    const { TEARDOWN_DELAY } = this.constructor as typeof CodeMirrorNodeView
    this.teardownTimer = setTimeout(
      () => this.teardownCodeMirror(),
      TEARDOWN_DELAY
    )
  }

  private cancelTeardown() {
    if (this.teardownTimer != null) {
      clearTimeout(this.teardownTimer)
      this.teardownTimer = null
    }
  }

  private onExtensionsChange = (extensions: Extension[]) => {
    if (extensions === this.extensions) return
    this.extensions = extensions
    if (!this.initialized) return
    this.cm.dispatch({ effects: this.extensionsConf.reconfigure(extensions) })
  }

  private forwardUpdate = (update: ViewUpdate) => {
    if (this.updating || !this.cm.hasFocus) return
    let offset = (this.getPos() ?? 0) + 1
    const { main } = update.state.selection
    const selFrom = offset + main.from
    const selTo = offset + main.to
    const pmSel = this.view.state.selection
    if (update.docChanged || pmSel.from !== selFrom || pmSel.to !== selTo) {
      const tr = this.view.state.tr
      update.changes.iterChanges((fromA, toA, fromB, toB, text) => {
        if (text.length)
          tr.replaceWith(
            offset + fromA,
            offset + toA,
            this.view.state.schema.text(text.toString())
          )
        else tr.delete(offset + fromA, offset + toA)
        offset += toB - fromB - (toA - fromA)
      })
      tr.setSelection(TextSelection.create(tr.doc, selFrom, selTo))
      this.view.dispatch(tr)
    }
  }

  /// The keys of CodeMirror that reach out to ProseMirror. A subclass can
  /// add its own after them. The ones that change the document do nothing
  /// while the editor is not editable.
  protected codeMirrorKeymap(): KeyBinding[] {
    const view = this.view
    const edit = (name: 'undo' | 'redo') => () =>
      view.editable &&
      !!this.getHistory()?.[name](view.state, view.dispatch, view)
    return [
      { key: 'ArrowUp', run: () => this.maybeEscape('line', -1) },
      { key: 'ArrowLeft', run: () => this.maybeEscape('char', -1) },
      { key: 'ArrowDown', run: () => this.maybeEscape('line', 1) },
      { key: 'ArrowRight', run: () => this.maybeEscape('char', 1) },
      {
        key: 'Mod-Enter',
        run: () => {
          if (!view.editable) return false
          if (!exitCode(view.state, view.dispatch)) return false

          view.focus()
          return true
        },
      },
      { key: 'Mod-z', run: edit('undo') },
      { key: 'Shift-Mod-z', run: edit('redo') },
      { key: 'Mod-y', run: edit('redo') },
    ]
  }

  private maybeEscape = (unit: 'line' | 'char', dir: -1 | 1): boolean => {
    const { state } = this.cm
    let main: SelectionRange | Line = state.selection.main
    if (!main.empty) return false
    if (unit === 'line') main = state.doc.lineAt(main.head)
    if (dir < 0 ? main.from > 0 : main.to < state.doc.length) return false

    const targetPos = (this.getPos() ?? 0) + (dir < 0 ? 0 : this.node.nodeSize)
    const selection = TextSelection.near(
      this.view.state.doc.resolve(targetPos),
      dir
    )
    const tr = this.view.state.tr.setSelection(selection).scrollIntoView()
    this.view.dispatch(tr)
    this.view.focus()
    return true
  }

  setSelection(anchor: number, head: number) {
    if (!this.initializeCodeMirror()) return

    if (!this.cm.dom.isConnected) return

    this.cm.focus()
    this.updating = true
    try {
      this.cm.dispatch({ selection: { anchor, head } })
    } finally {
      this.updating = false
    }
  }

  update(node: Node) {
    if (node.type !== this.node.type) return false

    if (this.updating) return true

    this.node = node
    this.onNodeUpdate(node)

    if (!this.initialized) {
      // Update the placeholder text
      const code = this.placeholder?.firstElementChild
      if (code && code.textContent !== node.textContent) {
        code.textContent = node.textContent
        // The kept height belongs to the old content.
        this.releaseHeight()
      }
      return true
    }

    if (this.view.editable === this.cm.state.readOnly) {
      this.cm.dispatch({
        effects: this.readOnlyConf.reconfigure(
          EditorState.readOnly.of(!this.view.editable)
        ),
      })
    }

    const change = computeChange(this.cm.state.doc.toString(), node.textContent)
    if (change) {
      this.updating = true
      try {
        this.cm.dispatch({
          changes: { from: change.from, to: change.to, insert: change.text },
          // Only follow the change when the user can actually be editing here,
          // so programmatic updates don't scroll a readonly editor around.
          scrollIntoView: this.view.editable,
        })
      } finally {
        this.updating = false
      }
    }
    return true
  }

  selectNode() {
    const ready = this.initializeCodeMirror()
    this.nodeSelected = true
    this.onSelect(true)
    if (ready) this.cm.focus()
  }

  deselectNode() {
    this.nodeSelected = false
    this.onSelect(false)
  }

  stopEvent(_event: Event) {
    return true
  }

  destroy() {
    this.disposeExtensionsWatcher?.()
    this.cancelTeardown()
    getSharedObserver().unobserve(this.dom)
    visibilityCallbacks.delete(this.dom)
    if (this.initialized) {
      this.unmount()
      this.cm.destroy()
    }
  }
}

function computeChange(
  oldVal: string,
  newVal: string
): { from: number; to: number; text: string } | null {
  if (oldVal === newVal) return null

  let start = 0
  let oldEnd = oldVal.length
  let newEnd = newVal.length

  while (
    start < oldEnd &&
    oldVal.charCodeAt(start) === newVal.charCodeAt(start)
  )
    ++start

  while (
    oldEnd > start &&
    newEnd > start &&
    oldVal.charCodeAt(oldEnd - 1) === newVal.charCodeAt(newEnd - 1)
  ) {
    oldEnd--
    newEnd--
  }

  return { from: start, to: oldEnd, text: newVal.slice(start, newEnd) }
}
