import type { LanguageSupport } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'

import { Compartment, StateEffect } from '@codemirror/state'
import { EditorView as CodeMirror } from '@codemirror/view'
import {
  CodeMirrorNodeView,
  type CodeMirrorExtensionsWatcher,
} from '@milkdown/kit/component/code-block'
import { undoInputRule } from '@milkdown/kit/prose/inputrules'
import { Selection } from '@milkdown/kit/prose/state'

/// The options of `FrontmatterCodeView`.
export interface FrontmatterCodeViewOptions {
  extensions: Extension[]
  watchExtensions: CodeMirrorExtensionsWatcher
  /// The language of a format, or `null` for none. Called each time
  /// CodeMirror is created, and when the format changes.
  loadLanguage: (format: string) => Promise<LanguageSupport | null>
  /// The label of the frontmatter. It is the accessible name of the text
  /// box, with the format when it is not YAML.
  label: string
}

// The format that the name does not tell. It is the usual one.
const DEFAULT_FORMAT = 'yaml'

/// The source view of the frontmatter: its text in a CodeMirror editor.
/// `FrontmatterView` shows it, under its header.
export class FrontmatterCodeView extends CodeMirrorNodeView {
  protected readonly placeholderClass = 'milkdown-frontmatter-placeholder'

  private readonly loadLanguage: (
    format: string
  ) => Promise<LanguageSupport | null>
  private readonly label: string
  // The accessible name of the text box of CodeMirror.
  private readonly nameConf = new Compartment()
  private format: string

  constructor(
    node: Node,
    view: EditorView,
    getPos: () => number | undefined,
    options: FrontmatterCodeViewOptions
  ) {
    super(node, view, getPos, options.extensions, options.watchExtensions)
    this.loadLanguage = options.loadLanguage
    this.label = options.label
    this.format = String(node.attrs.format)
    // Only the text box of CodeMirror has the name, in `afterInit`. The
    // label of the header is for the eyes only.
    this.dom.className = 'frontmatter-code'
    this.start()
  }

  // The accessible name: the label, and the format when it is not YAML.
  private get name() {
    return this.format === DEFAULT_FORMAT
      ? this.label
      : `${this.label} (${this.format})`
  }

  protected mount() {
    this.dom.append(this.cm.dom)
  }

  protected unmount() {
    this.cm.dom.remove()
  }

  private nameExtension() {
    return CodeMirror.contentAttributes.of({ 'aria-label': this.name })
  }

  protected override afterInit() {
    this.cm.dispatch({
      effects: StateEffect.appendConfig.of(
        this.nameConf.of(this.nameExtension())
      ),
    })
    this.applyLanguage()
  }

  private applyLanguage() {
    const cm = this.cm
    const format = this.format
    this.loadLanguage(format)
      .then((language) => {
        // The editor can be gone, made again, or have another format by
        // then.
        if (!this.initialized || this.cm !== cm || this.format !== format)
          return
        cm.dispatch({ effects: this.languageConf.reconfigure(language ?? []) })
      })
      .catch(console.error)
  }

  protected override onNodeUpdate(node: Node) {
    const format = String(node.attrs.format)
    if (format === this.format) return
    this.format = format
    if (!this.initialized) return
    this.cm.dispatch({
      effects: [
        this.languageConf.reconfigure([]),
        this.nameConf.reconfigure(this.nameExtension()),
      ],
    })
    this.applyLanguage()
  }

  // The focus can leave the editor from CodeMirror. `focusout` goes on
  // to the editor, so that its plugins see that.
  override stopEvent(event: Event) {
    return event.type !== 'focusout'
  }

  protected override codeMirrorKeymap(): KeyBinding[] {
    return [
      ...super.codeMirrorKeymap(),
      { key: 'Backspace', run: () => this.removeWhenEmpty(true) },
      { key: 'Mod-Backspace', run: () => this.removeWhenEmpty(false) },
      { key: 'Shift-Backspace', run: () => this.removeWhenEmpty(false) },
    ]
  }

  /// Remove the frontmatter when its text is empty, as the keymap of the
  /// plugin does for the text block. The caret goes to the start of the
  /// body. Right after the input rule, the plain Backspace gives the
  /// typed fence back instead, as in the body.
  private removeWhenEmpty(plain: boolean) {
    const { view } = this
    if (!view.editable) return false
    const { state: cmState } = this.cm
    if (cmState.doc.length > 0 || cmState.selection.ranges.length > 1)
      return false
    const pos = this.getPos()
    if (pos == null) return false

    if (plain && undoInputRule(view.state, view.dispatch)) {
      view.focus()
      return true
    }

    const tr = view.state.tr.delete(pos, pos + this.node.nodeSize)
    tr.setSelection(Selection.near(tr.doc.resolve(pos), 1))
    view.dispatch(tr.scrollIntoView())
    view.focus()
    return true
  }
}
