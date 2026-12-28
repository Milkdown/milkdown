import type { LanguageSupport } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { EditorHistory } from '@milkdown/kit/core'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'

import { StateEffect } from '@codemirror/state'
import { EditorView as CodeMirror } from '@codemirror/view'
import {
  CodeMirrorNodeView,
  type CodeMirrorExtensionsWatcher,
} from '@milkdown/kit/component/code-block'
import { TextSelection } from '@milkdown/kit/prose/state'

/// The texts of the editors of MDX code.
export interface MdxCodeEditorConfig {
  /// The label of the `import` and `export` statements.
  esmLabel: string
  /// The name of an expression for assistive technology. The braces
  /// around it are what the reader sees.
  expressionLabel: string
  /// The name of a piece of text that is not valid MDX for assistive
  /// technology. The reader sees the message of the parser.
  invalidLabel: string
}

/// The kinds of node that are edited in CodeMirror.
export type MdxCodeKind = 'esm' | 'expression' | 'invalid'

export interface MdxCodeViewOptions {
  kind: MdxCodeKind
  extensions: Extension[]
  watchExtensions: CodeMirrorExtensionsWatcher
  /// Get the undo history of the editor.
  getHistory: () => EditorHistory | null
  /// The language of the code, or `null` for none. Called each time
  /// CodeMirror is created.
  loadLanguage: () => Promise<LanguageSupport | null>
  config: MdxCodeEditorConfig
}

const typeOf: Record<MdxCodeKind, string> = {
  esm: 'mdx-esm',
  expression: 'mdx-flow-expression',
  invalid: 'mdx-invalid',
}

function element(tag: string, className: string) {
  const dom = document.createElement(tag)
  dom.className = className
  return dom
}

// A part of the view that is not text of the document.
function decoration(className: string, text: string) {
  const dom = element('span', className)
  dom.textContent = text
  dom.setAttribute('aria-hidden', 'true')
  return dom
}

/// The view of `mdx_esm`, `mdx_flow_expression` and `mdx_invalid`: the
/// code in a CodeMirror editor, with a label, the braces of an expression,
/// or the message of the parser around it.
export class MdxCodeView extends CodeMirrorNodeView {
  protected readonly placeholderClass = 'milkdown-mdx-code-placeholder'

  private readonly host: HTMLElement
  private readonly message: HTMLElement | null = null
  private readonly loadLanguage: () => Promise<LanguageSupport | null>
  private readonly label: string

  constructor(
    node: Node,
    view: EditorView,
    getPos: () => number | undefined,
    options: MdxCodeViewOptions
  ) {
    super(
      node,
      view,
      getPos,
      options.extensions,
      options.getHistory,
      options.watchExtensions
    )
    const { kind, config } = options
    this.loadLanguage = options.loadLanguage

    this.dom.className = 'milkdown-mdx-code'
    this.dom.dataset.type = typeOf[kind]
    this.host = element('div', 'mdx-code-editor')
    this.label =
      kind === 'esm'
        ? config.esmLabel
        : kind === 'expression'
          ? config.expressionLabel
          : config.invalidLabel
    // A name needs a role. The group has it while the code is a
    // placeholder too, and the text box of CodeMirror gets it in
    // `afterInit`.
    this.dom.setAttribute('role', 'group')
    this.dom.setAttribute('aria-label', this.label)

    if (kind === 'esm') {
      this.dom.append(decoration('mdx-code-label', config.esmLabel))
      this.dom.append(this.host)
    } else if (kind === 'expression') {
      const body = element('div', 'mdx-code-body')
      body.append(
        decoration('mdx-code-brace open', '{'),
        this.host,
        decoration('mdx-code-brace close', '}')
      )
      this.dom.append(body)
    } else {
      this.message = element('div', 'mdx-code-message')
      this.message.setAttribute('role', 'note')
      this.updateMessage(node)
      this.dom.append(this.message, this.host)
    }

    this.start()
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

  protected override afterInit() {
    const cm = this.cm
    cm.dispatch({
      effects: StateEffect.appendConfig.of(
        CodeMirror.contentAttributes.of({ 'aria-label': this.label })
      ),
    })
    this.loadLanguage()
      .then((language) => {
        // The editor can be gone, or made again, by then.
        if (!language || !this.initialized || this.cm !== cm) return
        cm.dispatch({ effects: this.languageConf.reconfigure(language) })
      })
      .catch(console.error)
  }

  protected override onNodeUpdate(node: Node) {
    this.updateMessage(node)
  }

  private updateMessage(node: Node) {
    if (!this.message) return
    // The message comes from the document, so it is text, never HTML.
    const message = String(node.attrs.message ?? '')
    this.message.textContent = message
    this.message.hidden = message.length === 0
  }

  // The focus can leave the editor from CodeMirror. `focusout` goes on
  // to the editor, so that its plugins see that.
  override stopEvent(event: Event) {
    return event.type !== 'focusout'
  }

  protected override codeMirrorKeymap(): KeyBinding[] {
    return [
      ...super.codeMirrorKeymap(),
      { key: 'Backspace', run: this.removeWhenEmpty },
    ]
  }

  /// Remove the node when its text is empty. The caret goes to the end of
  /// the text before it, as Backspace does at the start of a block. A
  /// parent that can not be without the node gets an empty paragraph in
  /// its place, and the caret goes into that paragraph.
  private removeWhenEmpty = () => {
    if (!this.view.editable) return false
    const { state: cmState } = this.cm
    if (cmState.doc.length > 0 || cmState.selection.ranges.length > 1)
      return false
    const pos = this.getPos()
    if (pos == null) return false

    const { state } = this.view
    const $pos = state.doc.resolve(pos)
    const index = $pos.index()
    const { parent } = $pos
    const tr = state.tr
    if (parent.canReplace(index, index + 1)) {
      tr.delete(pos, pos + this.node.nodeSize)
      tr.setSelection(TextSelection.near(tr.doc.resolve(pos), -1))
    } else {
      const paragraph = state.schema.nodes.paragraph
      if (!paragraph || !parent.canReplaceWith(index, index + 1, paragraph))
        return false
      tr.replaceWith(pos, pos + this.node.nodeSize, paragraph.create())
      tr.setSelection(TextSelection.create(tr.doc, pos + 1))
    }
    this.view.dispatch(tr.scrollIntoView())
    this.view.focus()
    return true
  }
}
