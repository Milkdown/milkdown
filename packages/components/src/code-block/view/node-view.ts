import type { Extension } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { EditorHistory } from '@milkdown/core'
import type { Node } from '@milkdown/prose/model'
import type { EditorView } from '@milkdown/prose/view'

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

import {
  CodeMirrorNodeView,
  reportCodeMirrorError,
} from './code-mirror-node-view'
import { CodeBlock } from './components/code-block'

export class CodeMirrorBlock extends CodeMirrorNodeView {
  app!: App

  selected = ref(false)
  language = ref('')
  text = ref('')

  protected readonly placeholderClass = 'milkdown-code-block-placeholder'

  /// The language that is loaded or loading, or `null` when none is.
  private languageName: string | null = null
  private languageLoad = 0
  private disposeSelectedWatcher: WatchHandle
  /**
   * Whether only the preview is shown. It lives here, not in the block UI,
   * so that it survives a teardown. Set on the first mount.
   */
  private previewOnlyMode: Ref<boolean> | null = null

  constructor(
    node: Node,
    view: EditorView,
    getPos: () => number | undefined,
    public loader: LanguageLoader,
    public config: CodeBlockConfig,
    getHistory: () => EditorHistory | null,
    watchConfig?: (watcher: (config: CodeBlockConfig) => void) => () => void
  ) {
    super(
      node,
      view,
      getPos,
      config.extensions,
      getHistory,
      watchConfig &&
        ((onChange: (extensions: Extension[]) => void) =>
          watchConfig(({ extensions }) => onChange(extensions)))
    )

    this.text.value = this.node.textContent
    this.language.value = this.node.attrs.language ?? ''

    this.dom.className = 'milkdown-code-block'

    this.disposeSelectedWatcher = watchEffect(() => {
      const isSelected = this.selected.value
      if (isSelected) {
        this.dom.classList.add('selected')
      } else {
        this.dom.classList.remove('selected')
      }
    })

    this.start()
  }

  protected mount() {
    this.app = this.createApp()
    this.app.mount(this.dom)
  }

  protected unmount() {
    this.app.unmount()
    // CodeMirror is destroyed. A load that ends now has no editor, and the
    // next editor loads its language again.
    this.languageName = null
    this.languageLoad++
  }

  protected override afterInit() {
    this.updateLanguage()
  }

  protected override onSelect(selected: boolean) {
    this.selected.value = selected
  }

  protected override onNodeUpdate(node: Node) {
    this.text.value = node.textContent
    this.language.value = node.attrs.language ?? ''
    if (this.initialized) this.updateLanguage()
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
    app.config.errorHandler = (error) => reportCodeMirrorError(error)
    return app
  }

  private updateLanguage() {
    const languageName = this.node.attrs.language ?? ''

    if (languageName === this.languageName) return

    this.languageName = languageName
    this.language.value = languageName
    // A language loads async. Only the last load is applied, so a load
    // that ends after the language changed again does not replace it.
    const load = ++this.languageLoad

    // A loader can also throw at once. In the chain, that error goes to
    // the same handler as a rejected load.
    Promise.resolve()
      .then(() => this.loader.load(languageName))
      .then((support) => {
        if (load !== this.languageLoad || !this.initialized) return
        // A language with no support drops the support of the language
        // before it.
        this.cm.dispatch({
          effects: this.languageConf.reconfigure(support ?? []),
        })
      })
      .catch((error: unknown) => {
        console.error(error)
        if (load !== this.languageLoad) return
        // The support of the language before it does not fit the new
        // language. The next update of the node tries the load again.
        this.languageName = null
        if (this.initialized)
          this.cm.dispatch({ effects: this.languageConf.reconfigure([]) })
      })
  }

  protected override codeMirrorKeymap(): KeyBinding[] {
    return [
      ...super.codeMirrorKeymap(),
      {
        key: 'Backspace',
        run: () => {
          if (!this.view.editable) return false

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

  override destroy() {
    super.destroy()
    this.disposeSelectedWatcher()
  }

  setLanguage = (language: string) => {
    const pos = this.getPos() ?? 0
    const tr = this.view.state.tr.setNodeAttribute(pos, 'language', language)
    // A block without a language has no meta: markdown has no place for
    // it. The schema of `@milkdown/preset-commonmark` says the same.
    if (!language && 'meta' in this.node.attrs)
      tr.setNodeAttribute(pos, 'meta', null)
    this.view.dispatch(tr)
  }

  getAllLanguages = () => {
    return this.loader.getAll()
  }
}
