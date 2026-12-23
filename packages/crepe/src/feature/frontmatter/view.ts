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
  /// The label above the editor. It is also the accessible name.
  label: string
}

// The format that the label does not show. It is the usual one.
const DEFAULT_FORMAT = 'yaml'

function element(tag: string, className: string) {
  const dom = document.createElement(tag)
  dom.className = className
  return dom
}

/// The view of the frontmatter: its text in a CodeMirror editor, with a
/// label above it. The label shows the format too, when it is not YAML.
export class FrontmatterCodeView extends CodeMirrorNodeView {
  protected readonly placeholderClass = 'milkdown-frontmatter-placeholder'

  private readonly host: HTMLElement
  private readonly formatDOM: HTMLElement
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

    this.dom.className = 'milkdown-frontmatter'
    // Only the text box of CodeMirror has the name, in `afterInit`. A
    // group with the same name around it makes a screen reader say the
    // name two times. The label is for the eyes only.

    const header = element('div', 'frontmatter-header')
    header.setAttribute('aria-hidden', 'true')
    const labelDOM = element('span', 'frontmatter-label')
    labelDOM.textContent = this.label
    this.formatDOM = element('span', 'frontmatter-format')
    header.append(labelDOM, this.formatDOM)

    this.host = element('div', 'frontmatter-editor')
    this.dom.append(header, this.host)
    this.syncFormat()

    this.start()
  }

  // The accessible name: the label, and the format when it is not YAML.
  private get name() {
    return this.format === DEFAULT_FORMAT
      ? this.label
      : `${this.label} (${this.format})`
  }

  private syncFormat() {
    this.dom.dataset.format = this.format
    this.formatDOM.textContent = this.format
    this.formatDOM.hidden = this.format === DEFAULT_FORMAT
  }

  // A node selection of the frontmatter is shown with a class, as for a
  // code block. `CodeMirrorNodeView` handles `selectNode`, so ProseMirror
  // does not add `ProseMirror-selectednode`.
  protected override onSelect(selected: boolean) {
    this.dom.classList.toggle('selected', selected)
  }

  protected override placeholderHost() {
    return this.host
  }

  protected mount() {
    this.host.append(this.cm.dom)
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
    this.syncFormat()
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
