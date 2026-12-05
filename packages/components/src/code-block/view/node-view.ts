import type { Extension, Line, SelectionRange } from '@codemirror/state'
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
import { redo, undo } from '@milkdown/prose/history'
import { TextSelection } from '@milkdown/prose/state'
import {
  createApp,
  ref,
  watchEffect,
  type App,
  type Ref,
  type WatchHandle,
} from 'vue'

import type { CodeBlockConfig } from '../config'
import type { LanguageLoader } from './loader'

import { CodeBlock } from './components/code-block'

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

// Report an error without throwing it at the caller. `reportError` still
// reaches global error handlers and error monitoring.
function report(error: unknown) {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(error)
  } else {
    console.error(error)
  }
}

export class CodeMirrorBlock implements NodeView {
  /** Delay before tearing down an off-screen CodeMirror instance. */
  static TEARDOWN_DELAY = 5000

  dom: HTMLElement
  cm!: CodeMirror
  app!: App

  selected = ref(false)
  language = ref('')
  text = ref('')

  private initialized = false
  /** The extensions of the last failed initialization. */
  private failedExtensions: Extension[] | null = null
  private updating = false
  private languageName: string = ''
  private disposeSelectedWatcher: WatchHandle
  private teardownTimer: ReturnType<typeof setTimeout> | null = null
  /**
   * Whether only the preview is shown. It lives here, not in the block UI,
   * so that it survives a teardown. Set on the first mount.
   */
  private previewOnlyMode: Ref<boolean> | null = null

  private readonly languageConf: Compartment
  private readonly readOnlyConf: Compartment
  private readonly extensionsConf: Compartment
  private extensions: Extension[]
  private disposeConfigWatcher?: () => void

  constructor(
    public node: Node,
    public view: EditorView,
    public getPos: () => number | undefined,
    public loader: LanguageLoader,
    public config: CodeBlockConfig,
    watchConfig?: (watcher: (config: CodeBlockConfig) => void) => () => void
  ) {
    this.languageConf = new Compartment()
    this.readOnlyConf = new Compartment()
    this.extensionsConf = new Compartment()
    this.extensions = config.extensions
    this.disposeConfigWatcher = watchConfig?.(this.onConfigChange)

    this.text.value = this.node.textContent
    this.language.value = this.node.attrs.language ?? ''

    this.dom = document.createElement('div')
    this.dom.className = 'milkdown-code-block'

    this.disposeSelectedWatcher = watchEffect(() => {
      const isSelected = this.selected.value
      if (isSelected) {
        this.dom.classList.add('selected')
      } else {
        this.dom.classList.remove('selected')
      }
    })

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
    while (this.dom.firstChild) {
      this.dom.removeChild(this.dom.firstChild)
    }
    const pre = document.createElement('pre')
    pre.className = 'milkdown-code-block-placeholder'
    const code = document.createElement('code')
    code.textContent = this.node.textContent
    pre.appendChild(code)
    this.dom.appendChild(pre)
  }

  /**
   * Create the CodeMirror instance and mount the block UI.
   * Returns `false` when it fails. The block then stays an uninitialized
   * placeholder. It tries again only after the extensions change, because
   * the same extensions would fail the same way.
   */
  private initializeCodeMirror(): boolean {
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

      const placeholder = this.dom.querySelector(
        '.milkdown-code-block-placeholder'
      )
      if (placeholder) {
        this.dom.removeChild(placeholder)
      }

      this.app = this.createApp()
      this.app.mount(this.dom)
      this.releaseHeight()
    } catch (error) {
      // Don't rethrow. The caller can be ProseMirror in the middle of a
      // state update, or the shared intersection observer, which would
      // skip the other code blocks.
      cm?.destroy()
      this.renderPlaceholder()
      this.failedExtensions = this.extensions
      report(error)
      return false
    }

    // Set only after a full success, so that `destroy` and
    // `teardownCodeMirror` can trust `cm` and `app`.
    this.initialized = true
    this.failedExtensions = null
    this.updateLanguage()
    return true
  }

  private teardownCodeMirror() {
    if (!this.initialized) return
    // Don't tear down if the user is focused on this block
    if (this.cm.hasFocus || this.selected.value) return

    const { height } = this.dom.getBoundingClientRect()

    this.app.unmount()
    this.cm.destroy()
    this.initialized = false
    this.languageName = ''

    this.renderPlaceholder()
    this.holdHeight(height)
  }

  /**
   * Keep the height of the torn down block, so that the document does not
   * jump when the placeholder is shorter or taller than the block UI.
   */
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
    this.teardownTimer = setTimeout(
      () => this.teardownCodeMirror(),
      CodeMirrorBlock.TEARDOWN_DELAY
    )
  }

  private cancelTeardown() {
    if (this.teardownTimer != null) {
      clearTimeout(this.teardownTimer)
      this.teardownTimer = null
    }
  }

  // Only `extensions` is applied to a live code block. The other options
  // are read when the code block is created.
  private onConfigChange = ({ extensions }: CodeBlockConfig) => {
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

  private createApp = () => {
    this.previewOnlyMode ??= ref(
      this.config.previewOnlyByDefault ?? !this.view.editable
    )
    const app = createApp(CodeBlock, {
      text: this.text,
      selected: this.selected,
      codemirror: this.cm,
      language: this.language,
      previewOnlyMode: this.previewOnlyMode,
      getAllLanguages: this.getAllLanguages,
      getReadOnly: () => !this.view.editable,
      setLanguage: this.setLanguage,
      config: this.config,
    })
    // Without a handler, a Vue dev build throws a component error, such as
    // one from `renderPreview`, out of `mount`. That leaves a half-mounted
    // app whose watchers can never be stopped.
    app.config.errorHandler = (error) => report(error)
    return app
  }

  private updateLanguage() {
    const languageName = this.node.attrs.language

    if (languageName === this.languageName) return

    this.language.value = languageName
    const language = this.loader.load(languageName ?? '')

    language
      .then((lang) => {
        if (lang) {
          this.cm.dispatch({
            effects: this.languageConf.reconfigure(lang),
          })
          this.languageName = languageName
        }
      })
      .catch(console.error)
  }

  private codeMirrorKeymap = (): KeyBinding[] => {
    const view = this.view
    return [
      { key: 'ArrowUp', run: () => this.maybeEscape('line', -1) },
      { key: 'ArrowLeft', run: () => this.maybeEscape('char', -1) },
      { key: 'ArrowDown', run: () => this.maybeEscape('line', 1) },
      { key: 'ArrowRight', run: () => this.maybeEscape('char', 1) },
      {
        key: 'Mod-Enter',
        run: () => {
          if (!exitCode(view.state, view.dispatch)) return false

          view.focus()
          return true
        },
      },
      { key: 'Mod-z', run: () => undo(view.state, view.dispatch) },
      { key: 'Shift-Mod-z', run: () => redo(view.state, view.dispatch) },
      { key: 'Mod-y', run: () => redo(view.state, view.dispatch) },
      {
        key: 'Backspace',
        run: () => {
          const ranges = this.cm.state.selection.ranges

          if (ranges.length > 1) return false

          const selection = ranges[0]

          if (selection && (!selection.empty || selection.anchor > 0))
            return false

          if (this.cm.state.doc.lines >= 2) return false

          const state = this.view.state
          const pos = this.getPos() ?? 0
          const tr = state.tr.replaceWith(
            pos,
            pos + this.node.nodeSize,
            state.schema.nodes.paragraph!.createChecked({}, this.node.content)
          )

          tr.setSelection(TextSelection.near(tr.doc.resolve(pos)))

          this.view.dispatch(tr)
          this.view.focus()
          return true
        },
      },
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
    this.text.value = node.textContent
    this.language.value = node.attrs.language ?? ''

    if (!this.initialized) {
      // Update the placeholder text
      const code = this.dom.querySelector(
        '.milkdown-code-block-placeholder code'
      )
      if (code && code.textContent !== node.textContent) {
        code.textContent = node.textContent
        // The kept height belongs to the old content.
        this.releaseHeight()
      }
      return true
    }

    this.updateLanguage()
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
    this.selected.value = true
    if (ready) this.cm.focus()
  }

  deselectNode() {
    this.selected.value = false
  }

  stopEvent() {
    return true
  }

  destroy() {
    this.disposeConfigWatcher?.()
    this.cancelTeardown()
    getSharedObserver().unobserve(this.dom)
    visibilityCallbacks.delete(this.dom)
    if (this.initialized) {
      this.app.unmount()
      this.cm.destroy()
    }
    this.disposeSelectedWatcher()
  }

  setLanguage = (language: string) => {
    this.view.dispatch(
      this.view.state.tr.setNodeAttribute(
        this.getPos() ?? 0,
        'language',
        language
      )
    )
  }

  getAllLanguages = () => {
    return this.loader.getAll()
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
