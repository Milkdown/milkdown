import type { Extension } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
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

  private languageName: string = ''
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
    watchConfig?: (watcher: (config: CodeBlockConfig) => void) => () => void
  ) {
    super(
      node,
      view,
      getPos,
      config.extensions,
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
    this.languageName = ''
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
