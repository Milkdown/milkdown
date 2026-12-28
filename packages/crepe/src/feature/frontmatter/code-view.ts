import type { LanguageSupport } from '@codemirror/language'
import type { Extension } from '@codemirror/state'
import type { KeyBinding } from '@codemirror/view'
import type { EditorHistory } from '@milkdown/kit/core'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView } from '@milkdown/kit/prose/view'

import {
  Compartment,
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from '@codemirror/state'
import {
  EditorView as CodeMirror,
  Decoration,
  GutterMarker,
  gutterLineClass,
} from '@codemirror/view'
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
  /// Get the undo history of the editor.
  getHistory: () => EditorHistory | null
  /// The language of a format, or `null` for none. Called each time
  /// CodeMirror is created, and when the format changes.
  loadLanguage: (format: string) => Promise<LanguageSupport | null>
  /// The label of the frontmatter. It is the accessible name of the text
  /// box, with the format when it is not YAML.
  label: string
  /// The offsets in a text of the lines that end the frontmatter early.
  /// See `findFrontmatterIssues`.
  fenceOffsets: (format: string, text: string) => number[]
  /// The id of the element that describes the text box, such as the
  /// warning of the header.
  describedBy?: string
}

// The mark of a line that ends the frontmatter, in the gutters.
class FenceGutterMarker extends GutterMarker {
  override elementClass = 'frontmatter-fence-gutter'
}

const fenceGutterMarker = new FenceGutterMarker()
const fenceLineDecoration = Decoration.line({ class: 'frontmatter-fence-line' })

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
  private readonly fenceOffsets: (format: string, text: string) => number[]
  private readonly describedBy: string | undefined
  // The accessible name of the text box of CodeMirror.
  private readonly nameConf = new Compartment()
  // The marks of the lines that end the frontmatter, for the format.
  private readonly fenceConf = new Compartment()
  private format: string

  constructor(
    node: Node,
    view: EditorView,
    getPos: () => number | undefined,
    options: FrontmatterCodeViewOptions
  ) {
    // The changes of CodeMirror go into the node by their offsets. With
    // only `\n` as a line break, a `\r` is a character of its line, and
    // the offsets are the ones of the text of the node.
    // The extensions that a watcher gives later need it too.
    const raw = (extensions: Extension[]) => [
      EditorState.lineSeparator.of('\n'),
      ...extensions,
    ]
    super(
      node,
      view,
      getPos,
      raw(options.extensions),
      options.getHistory,
      (onChange) =>
        options.watchExtensions((extensions) => onChange(raw(extensions)))
    )
    this.loadLanguage = options.loadLanguage
    this.label = options.label
    this.fenceOffsets = options.fenceOffsets
    this.describedBy = options.describedBy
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
    const attributes: Record<string, string> = { 'aria-label': this.name }
    if (this.describedBy) attributes['aria-describedby'] = this.describedBy
    return CodeMirror.contentAttributes.of(attributes)
  }

  // Mark each line that ends the frontmatter: the line, and its number
  // in the gutter. The marks come from the text of CodeMirror, so they
  // follow each change at once. They change nothing in the text.
  private fenceExtension() {
    const { format, fenceOffsets } = this
    const marks = (state: EditorState) => {
      const lines = new RangeSetBuilder<Decoration>()
      const gutter = new RangeSetBuilder<GutterMarker>()
      const { doc } = state
      // The text of CodeMirror can break its lines at other line endings
      // than the check, such as with `EditorState.lineSeparator`. So the
      // mark goes on the line of CodeMirror that has the fence. The
      // offsets are in the text, so they are always in the document.
      let last = -1
      for (const offset of fenceOffsets(format, doc.toString())) {
        if (offset > doc.length) continue
        const { from } = doc.lineAt(offset)
        if (from <= last) continue
        last = from
        lines.add(from, from, fenceLineDecoration)
        gutter.add(from, from, fenceGutterMarker)
      }
      return { lines: lines.finish(), gutter: gutter.finish() }
    }
    return StateField.define({
      create: marks,
      update: (value, tr) => (tr.docChanged ? marks(tr.state) : value),
      provide: (field) => [
        CodeMirror.decorations.from(field, (value) => value.lines),
        gutterLineClass.from(field, (value) => value.gutter),
      ],
    })
  }

  protected override afterInit() {
    this.cm.dispatch({
      effects: StateEffect.appendConfig.of([
        this.nameConf.of(this.nameExtension()),
        this.fenceConf.of(this.fenceExtension()),
      ]),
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
        this.fenceConf.reconfigure(this.fenceExtension()),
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
