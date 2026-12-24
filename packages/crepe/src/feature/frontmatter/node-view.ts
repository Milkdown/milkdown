import type { FrontmatterIssue } from '@milkdown/kit/plugin/frontmatter'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorView, NodeView } from '@milkdown/kit/prose/view'

import { Selection, TextSelection } from '@milkdown/kit/prose/state'
import { createApp, nextTick, shallowRef, type App, type ShallowRef } from 'vue'

import type { FrontmatterCodeView } from './code-view'
import type {
  CommitResult,
  Drafts,
  FocusTarget,
  PropertiesTexts,
  TableState,
} from './properties/component'
import type {
  Property,
  PropertyEdit,
  PropertyType,
  SourceReason,
} from './properties/model'

import { codeIcon } from '../../icons'
import {
  deepActive,
  findFocusTarget,
  focusTargetOf,
  isHistoryKey,
  PropertiesTable,
} from './properties/component'
import { readProperties, writeProperty } from './properties/model'

/// The views of a frontmatter: the table of its properties, or its
/// source.
export type FrontmatterViewMode = 'properties' | 'source'

/// Why the view shows the source by itself: a reason of
/// `readProperties`, or `write` when a change of the table could not be
/// written exactly.
export type FrontmatterSourceReason = SourceReason | 'write'

/// The kinds of the parts of a text that the editor cannot keep. See
/// `FrontmatterIssue`.
export type FrontmatterIssueKind = FrontmatterIssue['kind']

/// The texts of the view of a frontmatter.
export interface FrontmatterViewTexts extends PropertiesTexts {
  /// The name of the button that shows the source.
  source: string
  /// The message for each reason to show the source.
  reasons: Record<FrontmatterSourceReason, string>
  /// The warning for each kind of part of the text that the editor
  /// cannot keep.
  issues: Record<FrontmatterIssueKind, string>
}

/// The options of `FrontmatterView`.
export interface FrontmatterViewOptions {
  texts: FrontmatterViewTexts
  /// The view that a YAML frontmatter starts with.
  defaultView: FrontmatterViewMode
  /// Make the source view in CodeMirror. Without it, the source is the
  /// text of the node in the document.
  createCodeView: ((view: FrontmatterView) => FrontmatterCodeView) | null
  /// The parts of a text of a format that the editor cannot keep, in the
  /// order of the text. See `findFrontmatterIssues`.
  findIssues: (format: string, text: string) => FrontmatterIssue[]
  /// Write a new text of the frontmatter as one change. It gives `false`
  /// when the text is not written.
  setText: (text: string) => boolean
  /// Whether the editor is being destroyed. A field can lose the focus
  /// then, and its text is not written.
  closed: () => boolean
  /// The view that the user chose for each node. A view that is made
  /// again for the same node, such as after `setLocale`, shows it too.
  memory: WeakMap<Node, FrontmatterViewMode>
  /// The type of each key whose value the user made empty in the table.
  /// The row keeps its field, and a new value is written with this type.
  /// It is for the editor, and is not in the document. A hint applies
  /// only to a key with no value. The view keeps the last `HINT_LIMIT`
  /// hints that it set.
  hints: Map<string, PropertyType>
  /// Called when the view is destroyed.
  onDestroy?: (view: FrontmatterView) => void
  /// The view of the frontmatter at the start of the document now, or
  /// `null`. When the editor makes a new view there in the update in
  /// which a view goes, such as after `setLocale`, the new view takes the
  /// focus of the view that went.
  current?: () => FrontmatterView | null
  /// Run `task` once, after the update of the editor in which the view
  /// goes, when the DOM of the editor is in step with its state. A task
  /// is dropped when the editor is destroyed. Without it, the task runs
  /// in a microtask.
  afterUpdate?: (task: () => void) => void
}

// The part of a view that had the focus when the view went: the toggle,
// a part of the table, or another part, such as CodeMirror.
type FocusSpot =
  | { kind: 'toggle' }
  | { kind: 'table'; target: FocusTarget | null }
  | { kind: 'other' }

// The format that the label does not show, and the one format that the
// table reads.
const YAML = 'yaml'

// The order of the warnings in the header.
const ISSUE_ORDER: readonly FrontmatterIssueKind[] = ['fence', 'cr', 'nul']

// The types that a property with no value can keep as a hint.
const HINTED = new Set<PropertyType>(['number', 'date', 'datetime'])

// The count of hints to keep. A hint costs little when it is stale: it
// applies only to a key with no value. The oldest hint goes first.
const HINT_LIMIT = 100

// The edits of whole properties. When one of them cannot be written,
// the table stays, and shows why.
const WHOLE = new Set<PropertyEdit['kind']>([
  'addProperty',
  'removeProperty',
  'rename',
  'changeType',
  'move',
])

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string
) {
  const dom = document.createElement(tag)
  dom.className = className
  return dom
}

/// The node view of the frontmatter. A header with the label and a
/// toggle is above one of two views:
///
/// - The table of properties, for a YAML frontmatter that it can show.
/// - The source: `FrontmatterCodeView` when there is one, or else the
///   text of the node, in a `pre` that the editor manages.
///
/// The view starts with `defaultView`, and the toggle changes it. When
/// the table cannot show the YAML, the view shows the source by itself,
/// with the reason in the header. It goes back to the table when the
/// table can show the YAML again and the source does not have the focus.
/// A format that is not YAML has only the source, and no toggle.
///
/// When the text has a part that the editor cannot keep, such as a line
/// that ends the frontmatter early, the header shows a warning, and the
/// source marks the line. The table cannot write such a text, so the
/// view shows the source, as for a reason. The warning takes the place
/// of the reason. The warning changes no text and adds no step to the
/// history. Like a reason, it can move the focus from the table to the
/// source, and so the selection: see `#fallBack`.
///
/// What the view shows is not in the document. It is for this view, and
/// for a view that is made again for the same node.
export class FrontmatterView implements NodeView {
  dom: HTMLElement
  contentDOM?: HTMLElement

  readonly view: EditorView
  readonly getPos: () => number | undefined
  #node: Node
  readonly #options: FrontmatterViewOptions
  readonly #formatDOM: HTMLElement
  readonly #reasonDOM: HTMLElement
  readonly #warningDOM: HTMLElement
  readonly #toggle: HTMLButtonElement
  readonly #propertiesHost: HTMLElement
  readonly #sourceHost: HTMLElement
  readonly #pre: HTMLElement | null = null
  readonly #state: ShallowRef<TableState>
  readonly #drafts: Drafts = { flush: () => {}, cancel: () => {} }
  #app: App | null = null
  #code: FrontmatterCodeView | null = null
  // The view that the user chose with the toggle, or the default.
  #chosen: FrontmatterViewMode
  // The view that shows now.
  #mode: FrontmatterViewMode = 'source'
  #reason: FrontmatterSourceReason | null = null
  // The kinds of the parts of the text that the editor cannot keep.
  #issues: FrontmatterIssueKind[] = []
  #readable = false
  #editable: boolean
  // The edits that the fields write while the view goes. They are
  // written after it, into the text of the document at that time.
  #closing: PropertyEdit[] | null = null
  #destroyed = false

  constructor(
    node: Node,
    view: EditorView,
    getPos: () => number | undefined,
    options: FrontmatterViewOptions
  ) {
    this.#node = node
    this.view = view
    this.getPos = getPos
    this.#options = options
    this.#editable = view.editable
    this.#state = shallowRef({ properties: [], editable: view.editable })
    const { texts } = options

    this.dom = element('div', 'milkdown-frontmatter')

    // The label is for the eyes only. The table and the text box of the
    // source have the name.
    const header = element('div', 'frontmatter-header')
    header.contentEditable = 'false'
    const label = element('span', 'frontmatter-label')
    label.textContent = texts.label
    label.setAttribute('aria-hidden', 'true')
    this.#formatDOM = element('span', 'frontmatter-format')
    this.#formatDOM.setAttribute('aria-hidden', 'true')
    this.#reasonDOM = element('span', 'frontmatter-reason')
    this.#reasonDOM.setAttribute('role', 'status')
    // The warning describes the text box of CodeMirror. The text that the
    // editor manages is in the text box of the editor, so the status only
    // says it.
    this.#warningDOM = element('span', 'frontmatter-warning')
    this.#warningDOM.id = `milkdown-frontmatter-warning-${Math.random().toString(36).slice(2, 9)}`
    this.#warningDOM.setAttribute('role', 'status')
    this.#toggle = element('button', 'frontmatter-toggle')
    this.#toggle.type = 'button'
    this.#toggle.setAttribute('aria-label', texts.source)
    this.#toggle.title = texts.source
    this.#toggle.innerHTML = codeIcon.trim()
    this.#toggle.addEventListener('click', this.#onToggle)
    header.addEventListener('keydown', this.#onHeaderKey)
    header.append(
      label,
      this.#formatDOM,
      this.#reasonDOM,
      this.#warningDOM,
      this.#toggle
    )

    this.#propertiesHost = element('div', 'frontmatter-properties')
    this.#propertiesHost.contentEditable = 'false'
    this.#sourceHost = element('div', 'frontmatter-source')
    this.#sourceHost.addEventListener('focusout', this.#onSourceBlur)
    this.dom.addEventListener('focusin', this.#onFocusIn)
    if (!options.createCodeView) {
      const pre = element('pre', 'frontmatter-text')
      pre.dataset.type = 'frontmatter'
      const code = element('code', '')
      pre.append(code)
      this.#sourceHost.append(pre)
      this.#pre = pre
      this.contentDOM = code
    }
    this.dom.append(header, this.#propertiesHost, this.#sourceHost)

    this.#chosen = options.memory.get(node) ?? options.defaultView
    this.#read()
  }

  get #format() {
    return String(this.#node.attrs.format)
  }

  /// The node that the view shows.
  get node() {
    return this.#node
  }

  /// The view that shows now.
  get mode() {
    return this.#mode
  }

  /// The id of the warning in the header. It describes the text box of
  /// CodeMirror.
  get warningId() {
    return this.#warningDOM.id
  }

  /// Whether the editor manages the text of the source, in a `pre`.
  get managesText() {
    return !!this.contentDOM && this.#mode === 'source'
  }

  // The node in the document now. A view that the editor made again can
  // have an old node until its update.
  #liveNode(): Node | null {
    const pos = this.getPos()
    if (pos == null) return null
    const node = this.view.state.doc.nodeAt(pos)
    return node?.type === this.#node.type ? node : null
  }

  // The properties to show: a key with no value that the user made empty
  // in a field of a type keeps that type. The hints of other keys stay,
  // so that an undo or a redo that brings back an empty value finds its
  // hint.
  #withHints(properties: Property[]): Property[] {
    const { hints } = this.#options
    return properties.map((property) => {
      const hint = hints.get(property.key)
      if (!hint || property.type !== 'text' || property.value !== null)
        return property
      return { key: property.key, type: hint, value: '' } as Property
    })
  }

  // Read the text again, and show what it gives.
  #read() {
    const text = this.#node.textContent
    this.#editable = this.view.editable
    const kinds = new Set(
      this.#options.findIssues(this.#format, text).map((issue) => issue.kind)
    )
    this.#issues = ISSUE_ORDER.filter((kind) => kinds.has(kind))
    if (this.#format !== YAML) {
      this.#readable = false
      this.#reason = null
    } else if (this.#issues.length > 0) {
      // The table cannot write a text that the editor cannot keep: the
      // command does not take it. The warning tells why the source shows.
      this.#readable = false
      this.#reason = null
    } else {
      const read = readProperties(text)
      this.#readable = read.kind === 'properties'
      if (read.kind === 'properties') {
        if (this.#reason !== 'write') this.#reason = null
        this.#state.value = {
          properties: this.#withHints(read.properties),
          editable: this.view.editable,
        }
      } else {
        this.#reason = read.reason
      }
    }
    this.#show()
  }

  // Whether the source has the focus: the text box of CodeMirror, or the
  // caret of the editor in the text of the node.
  #sourceHasFocus() {
    if (this.#mode !== 'source') return false
    if (this.#code) {
      const root = this.dom.getRootNode() as Document | ShadowRoot
      return this.#sourceHost.contains(root.activeElement)
    }
    if (!this.#pre) return false
    const pos = this.getPos()
    if (pos == null || !this.view.hasFocus()) return false
    const { from, to } = this.view.state.selection
    return from > pos && to < pos + this.#node.nodeSize
  }

  // Choose the view to show. The table shows when the user chose it and
  // it can show the text. When it cannot, the source shows, and it stays
  // while it has the focus, so that it does not change under the caret.
  #show() {
    const prev = this.#mode
    let mode: FrontmatterViewMode
    if (this.#format !== YAML || this.#chosen === 'source') mode = 'source'
    else if (!this.#readable || this.#reason) mode = 'source'
    else if (prev === 'source' && this.#sourceHasFocus()) mode = 'source'
    else mode = 'properties'
    if (prev === 'properties' && mode === 'source') this.#fallBack()
    else {
      this.#mode = mode
      this.#render()
    }
  }

  // Show the source instead of the table. The focus that was in the
  // table goes to the toggle. When the toggle is disabled, it goes to the
  // start of the source, where the user can correct the text.
  #fallBack() {
    const focused = this.#tableHasFocus()
    this.#mode = 'source'
    this.#render()
    if (!focused) return
    if (!this.#toggle.disabled) {
      this.#toggle.focus()
      return
    }
    // The editor can update this view now: dispatch after the update.
    // This also runs when a warning or a reason comes from elsewhere, such
    // as an undo in the table or a collaborator. It moves only the
    // selection: the text and the history do not change.
    void Promise.resolve().then(() => {
      const pos = this.getPos()
      if (pos == null || this.#mode !== 'source' || this.view.isDestroyed)
        return
      const { state } = this.view
      const selection = TextSelection.create(state.doc, pos + 1)
      this.view.dispatch(state.tr.setSelection(selection))
      this.view.focus()
    })
  }

  #tableHasFocus() {
    const root = this.dom.getRootNode() as Document | ShadowRoot
    return this.#propertiesHost.contains(root.activeElement)
  }

  #render() {
    const format = this.#format
    const mode = this.#mode
    const { texts } = this.#options
    this.dom.dataset.format = format
    this.dom.dataset.view = mode
    this.#pre?.setAttribute('data-format', format)
    this.#formatDOM.textContent = format
    this.#formatDOM.hidden = format === YAML

    this.#toggle.hidden = format !== YAML
    this.#toggle.setAttribute('aria-pressed', String(mode === 'source'))
    // The table cannot show the text: the reason or the warning tells
    // why.
    this.#toggle.disabled = mode === 'source' && !this.#readable
    const warning = this.#issues.map((kind) => texts.issues[kind]).join(' ')
    if (this.#warningDOM.textContent !== warning)
      this.#warningDOM.textContent = warning
    // The warning takes the place of the reason. A line that ends the
    // frontmatter also makes a YAML of more than one document.
    const reason =
      mode === 'source' && this.#reason && !warning
        ? texts.reasons[this.#reason]
        : ''
    if (this.#reasonDOM.textContent !== reason)
      this.#reasonDOM.textContent = reason

    this.#propertiesHost.hidden = mode !== 'properties'
    // A move of a row stops when the table hides or cannot write.
    if (mode !== 'properties' || !this.view.editable) this.#drafts.cancel()
    this.#sourceHost.hidden = mode !== 'source'
    if (mode === 'properties' && !this.#app) this.#mountTable()
    if (mode === 'source' && !this.#code && this.#options.createCodeView) {
      this.#code = this.#options.createCodeView(this)
      this.#sourceHost.append(this.#code.dom)
    }
    if (format === YAML) this.#options.memory.set(this.#node, this.#chosen)
  }

  #mountTable() {
    const app = createApp(PropertiesTable, {
      state: this.#state,
      texts: this.#options.texts,
      drafts: this.#drafts,
      onCommit: this.#commit,
      onLeave: this.#leave,
      onHistory: this.#history,
    })
    app.mount(this.#propertiesHost)
    this.#app = app
  }

  #onToggle = () => {
    if (this.#mode === 'properties') this.#chosen = 'source'
    else if (this.#readable) {
      this.#chosen = 'properties'
      this.#reason = null
    } else return
    this.#mode = this.#chosen
    this.#render()
  }

  // The source lost the focus: the table shows again if it can.
  #onSourceBlur = (event: FocusEvent) => {
    const next = event.relatedTarget as globalThis.Node | null
    if (next && this.#sourceHost.contains(next)) return
    void Promise.resolve().then(() => {
      if (!this.#destroyed) this.#show()
    })
  }

  // The focus came into the header or the table. The selection of the
  // editor goes into the frontmatter too, as for the caret that comes in
  // with the arrow keys, so that what reads the selection, such as the
  // top bar, sees where the user is. The editor does not have the focus,
  // so the focus stays where it is. CodeMirror and the text that the
  // editor manages set the selection themselves.
  #onFocusIn = () => {
    this.#followFocus()
  }

  // Whether the selection of the editor is in the text of this node.
  #hasSelection() {
    const pos = this.getPos()
    const node = this.#liveNode()
    if (this.#destroyed || pos == null || !node) return false
    const { from, to } = this.view.state.selection
    return from > pos && to < pos + node.nodeSize
  }

  // Undo and redo work also when the toggle has the focus.
  #onHeaderKey = (event: KeyboardEvent) => {
    if (isHistoryKey(event) && this.#history(event)) event.preventDefault()
  }

  #commit = (edit: PropertyEdit): CommitResult => {
    if (this.#destroyed || this.#options.closed()) return 'stale'
    if (this.#closing) {
      this.#closing.push(edit)
      return 'done'
    }
    if (!this.view.editable) return 'stale'
    const node = this.#liveNode()
    if (!node) return 'stale'
    const text = node.textContent
    const result = writeProperty(text, edit)
    switch (result.kind) {
      case 'unchanged':
        // An empty value that changes its type changes only its hint. A
        // field that is made empty keeps its type, also when the value is
        // empty already.
        if (this.#hint(edit, text) || edit.kind === 'changeType') this.#read()
        return 'done'
      case 'invalid':
        return result.reason ?? 'invalid'
      case 'stale':
        return 'stale'
      case 'write':
        if (!this.#options.setText(result.text)) break
        // A plugin can refuse the change, such as during the review of a
        // diff. The field then shows the value of the document. A change
        // of a whole property has no such field: its row shows why.
        if (this.#liveNode()?.textContent !== result.text)
          return WHOLE.has(edit.kind) ? 'failed' : 'stale'
        // The hint is set after the write, so the table reads again.
        if (this.#hint(edit, result.text)) this.#read()
        return 'done'
      case 'failed':
        break
    }
    // The table shows why a change of a whole property is not written.
    // A value that cannot be written shows the source.
    if (WHOLE.has(edit.kind)) return 'failed'
    this.#reason = 'write'
    this.#fallBack()
    return 'failed'
  }

  // A property with no value keeps the type that the user gave it: a
  // field that is made empty, a new property, or a new type that the
  // value does not convert to. A new key gets the hint of the old one,
  // and the old one keeps it for an undo. A new key loses a stale hint
  // of its own when the old one has none. `text` is the text after the
  // edit. It gives whether a hint changed.
  #hint(edit: PropertyEdit, text: string): boolean {
    const { hints } = this.#options
    const { key } = edit
    const set = (name: string, type: PropertyType) => {
      if (hints.get(name) === type) return false
      // A new hint goes to the end, and the oldest one goes first.
      hints.delete(name)
      hints.set(name, type)
      while (hints.size > HINT_LIMIT) hints.delete(hints.keys().next().value!)
      return true
    }
    switch (edit.kind) {
      case 'rename': {
        const hint = hints.get(key)
        return hint ? set(edit.name, hint) : hints.delete(edit.name)
      }
      case 'addProperty':
      case 'changeType': {
        const read = readProperties(text)
        const property =
          read.kind === 'properties'
            ? read.properties.find((property) => property.key === key)
            : undefined
        const empty = property?.type === 'text' && property.value === null
        if (empty && HINTED.has(edit.type)) return set(key, edit.type)
        return hints.delete(key)
      }
      case 'number':
      case 'date':
      case 'datetime':
        return edit.text.trim() === '' ? set(key, edit.kind) : false
      default:
        return false
    }
  }

  // Give the function that puts the hints back as they are now, for a
  // write that fails.
  #keepHints() {
    const { hints } = this.#options
    const before = [...hints]
    return () => {
      hints.clear()
      for (const [key, type] of before) hints.set(key, type)
    }
  }

  // Write the edits of the fields of a view that went. `text` is the text
  // of the node when the view went. The edits are for that frontmatter:
  // when the document has another one now, they are dropped. Each edit
  // that is written goes into `written`.
  #writeLater(edits: PropertyEdit[], text: string, written: PropertyEdit[]) {
    const { view } = this
    if (view.isDestroyed || this.#options.closed() || !view.editable) return
    const first = view.state.doc.firstChild
    if (first?.type !== this.#node.type) return
    if (first.attrs.format !== this.#node.attrs.format) return
    if (first.textContent !== text) return
    for (const edit of edits) {
      const node = view.state.doc.firstChild
      if (node?.type !== this.#node.type || node.textContent !== text) return
      const result = writeProperty(text, edit)
      if (result.kind === 'unchanged') this.#hint(edit, text)
      if (result.kind !== 'write') continue
      // The hint is set before the write, because the new view reads the
      // text in the write. A plugin can refuse the change.
      const restore = this.#keepHints()
      this.#hint(edit, result.text)
      if (
        !this.#options.setText(result.text) ||
        view.state.doc.firstChild?.textContent !== result.text
      ) {
        restore()
        return
      }
      written.push(edit)
      text = result.text
    }
  }

  // Put the caret at the start of the body, and give the editor the
  // focus.
  #leave = () => {
    const pos = this.getPos()
    if (pos == null) return
    const { state } = this.view
    const after = Math.min(pos + this.#node.nodeSize, state.doc.content.size)
    const selection = Selection.near(state.doc.resolve(after), 1)
    this.view.dispatch(state.tr.setSelection(selection).scrollIntoView())
    this.view.focus()
  }

  // Run a key of undo or redo with the keys of the editor, so that its
  // own history, such as the one of a collaboration, does it.
  //
  // The history gives back the selection of its step, which can be in
  // the body. The focus stays in the table or the header, so the
  // selection goes back into the frontmatter, as for `#onFocusIn`.
  #history = (event: KeyboardEvent) => {
    const { view } = this
    if (!view.editable) return false
    const handled =
      view.someProp('handleKeyDown', (f) => f(view, event)) ?? false
    if (handled) this.#followFocus()
    return handled
  }

  // Put the selection of the editor at the end of the frontmatter while
  // the focus is in the header or the table. It does nothing when the
  // selection is in the frontmatter already.
  #followFocus() {
    if (this.#destroyed || !this.view.editable || this.view.composing) return
    if (!this.#controlsHaveFocus()) return
    const pos = this.getPos()
    const node = this.#liveNode()
    if (pos == null || !node || this.#hasSelection()) return
    const { state } = this.view
    const end = pos + node.nodeSize - 1
    const selection = TextSelection.create(state.doc, end)
    this.view.dispatch(state.tr.setSelection(selection))
  }

  // Whether the focus is in the header or the table: not in CodeMirror,
  // and not in the text that the editor manages.
  #controlsHaveFocus() {
    const root = this.dom.getRootNode() as Document | ShadowRoot
    const active = root.activeElement
    if (!active || !this.dom.contains(active)) return false
    if (this.contentDOM?.contains(active)) return false
    return !this.#code?.dom.contains(active)
  }

  /// Make ready for a press of the mouse in the body. The editor calls it
  /// before it reads the place of the press.
  ///
  /// - The text of the fields that is not written yet is written, as a
  ///   blur does, because the write can move the text of the body.
  /// - A press with Shift extends the selection of the editor. While the
  ///   focus is in the header or the table, or the selection is still in
  ///   the table after the focus left it, the user has no selection in
  ///   the text. So the selection goes to the place of the press first,
  ///   and the press puts the caret there, as a press without Shift does.
  ///
  /// It does nothing for a press with another button than the main one:
  /// the editor does not read its place.
  beforeBodyPress(event: MouseEvent) {
    // The editor reads the place of a press only for the main button.
    if (this.#destroyed || event.button !== 0) return
    this.#drafts.flush()
    if (!event.shiftKey || !this.view.editable) return
    // The selection of the editor that is still in the table, after the
    // focus left it for another element, is not a selection of the user
    // either.
    const inTable = this.#mode === 'properties' && this.#hasSelection()
    if (!this.#controlsHaveFocus() && !inTable) return
    const pos = this.getPos()
    const node = this.#liveNode()
    if (pos == null || !node) return
    const { state } = this.view
    const after = Math.min(pos + node.nodeSize, state.doc.content.size)
    const found = this.view.posAtCoords({
      left: event.clientX,
      top: event.clientY,
    })
    const at = found && found.pos >= after ? found.pos : after
    const selection = Selection.near(state.doc.resolve(at), 1)
    this.view.dispatch(state.tr.setSelection(selection))
    // The press then gives the same selection, so the editor does not
    // dispatch it, and does not put it in the DOM. WebKit then has no
    // DOM selection: the focus puts it there.
    this.view.focus()
  }

  /// Give the focus to the field of the last property, as the caret that
  /// comes into the frontmatter from the body. A table with no property
  /// gives it to the button that adds one. It does nothing for the
  /// source, and nothing when the selection of the editor left the
  /// frontmatter before the table is drawn.
  enter() {
    if (this.#mode !== 'properties' || !this.view.editable) return
    void nextTick(() => {
      // The caret can leave again before the table is drawn.
      if (this.#mode !== 'properties' || !this.#hasSelection()) return
      const rows = this.#propertiesHost.querySelectorAll(
        '.frontmatter-property[data-key]'
      )
      const target =
        rows[rows.length - 1]?.querySelector<HTMLElement>(
          '[data-primary]:not([disabled])'
        ) ??
        this.#propertiesHost.querySelector<HTMLElement>('.frontmatter-add') ??
        this.#toggle
      target.focus()
    })
  }

  /// Read what the editor changed without an update of the node: the
  /// editable state, and the caret that leaves the source that it
  /// manages.
  sync() {
    if (this.view.editable !== this.#editable) this.#read()
    else if (this.#mode === 'source' && this.#pre) this.#show()
  }

  // The editor calls it for a selection in the node when it has the
  // focus. A text that the editor manages has its own selection.
  get setSelection(): NodeView['setSelection'] {
    if (this.managesText) return undefined
    return this.#setSelection
  }

  #setSelection = (anchor: number, head: number) => {
    if (this.#mode === 'source') this.#code?.setSelection(anchor, head)
    else this.enter()
  }

  update(node: Node) {
    if (node.type !== this.#node.type) return false
    const prev = this.#node
    this.#node = node
    this.#code?.update(node)
    const changed =
      prev.attrs.format !== node.attrs.format ||
      prev.textContent !== node.textContent
    if (changed && this.#reason === 'write') this.#reason = null
    if (prev.attrs.format !== node.attrs.format && this.#format === YAML)
      this.#chosen = this.#options.defaultView
    if (changed || this.view.editable !== this.#editable) this.#read()
    else if (this.#format === YAML) this.#options.memory.set(node, this.#chosen)
    return true
  }

  selectNode() {
    this.dom.classList.add('selected')
    if (this.#mode === 'source') this.#code?.selectNode()
  }

  deselectNode() {
    this.dom.classList.remove('selected')
    this.#code?.deselectNode()
  }

  // The table, the header and CodeMirror handle their own events. The
  // focus can leave the editor from them, so `focusout` goes on to the
  // editor and its plugins see it.
  stopEvent(event: Event) {
    const target = event.target as globalThis.Node | null
    if (target && this.contentDOM?.contains(target)) return false
    return event.type !== 'focusout'
  }

  // The editor reads only the changes of the text that it manages, and
  // the selection in CodeMirror, as for a code block.
  ignoreMutation(mutation: MutationRecord | { type: 'selection' }) {
    const target = 'target' in mutation ? mutation.target : null
    if (target && this.contentDOM?.contains(target)) return false
    if (target && this.#code?.dom.contains(target))
      return mutation.type !== 'selection'
    return true
  }

  // The part of this view that has `element`.
  #spotOf(element: Element): FocusSpot {
    if (this.#toggle.contains(element)) return { kind: 'toggle' }
    if (this.#propertiesHost.contains(element))
      return { kind: 'table', target: focusTargetOf(element) }
    return { kind: 'other' }
  }

  // Give the focus to the part of this view that `spot` names. It gives
  // whether this view has the focus then.
  #takeFocus(spot: FocusSpot): boolean {
    if (this.#destroyed) return false
    let element: HTMLElement | null = null
    if (spot.kind === 'toggle') element = this.#toggle
    else if (spot.kind === 'table' && this.#mode === 'properties')
      element = findFocusTarget(this.#propertiesHost, spot.target)
    if (!element) return false
    element.focus()
    const root = this.dom.getRootNode() as Document | ShadowRoot
    const focused = element.contains(root.activeElement)
    // A row that the write of the view that went adds is drawn on the
    // next tick. Until then, the button that adds a property has the
    // focus.
    if (focused && spot.kind === 'table' && spot.target?.key != null) {
      const { target } = spot
      void nextTick(() => {
        if (this.#destroyed || root.activeElement !== element) return
        const found = findFocusTarget(this.#propertiesHost, target)
        if (found !== element) found?.focus()
      })
    }
    return focused
  }

  // The place of the focus in the table after the edits of the flush
  // that were written: a rename changes the key, and the row of a new
  // property is there only when its name is written.
  #afterEdits(
    spot: Extract<FocusSpot, { kind: 'table' }>,
    edits: PropertyEdit[]
  ): FocusSpot {
    const { target } = spot
    if (target?.key == null) return spot
    let key = target.key
    for (const edit of edits)
      if (edit.kind === 'rename' && edit.key === key) key = edit.name
    const added = edits.some(
      (edit) => edit.kind === 'addProperty' && edit.key === key
    )
    if (target.fresh && !added) return { kind: 'table', target: null }
    return {
      kind: 'table',
      target: { key, part: target.part, item: target.item },
    }
  }

  // The view went while it had the focus, and the focus went with its
  // elements. When nothing else took the focus, it goes back: to the same
  // part of the new view of the frontmatter, when the update made one, or
  // else to the editor, with the selection that the change gave. It runs
  // after the update: see `afterUpdate`.
  #giveFocusBack(spot: FocusSpot) {
    const { view } = this
    if (view.isDestroyed || view.hasFocus()) return
    const doc = this.dom.ownerDocument
    const active = deepActive(doc)
    if (active && active !== doc.body) return
    const next = this.#options.current?.()
    if (next && next !== this && next.#takeFocus(spot)) return
    view.focus()
  }

  // The text of the fields that is not written is written once, after
  // the view goes, into the document of that time. A view that goes with
  // its editor writes nothing. When the view had the focus, the focus
  // goes back after that: see `#giveFocusBack`. Both run after the update
  // in which the view goes.
  destroy() {
    const root = this.dom.getRootNode() as Document | ShadowRoot
    const active = root.activeElement
    const spot =
      active && this.dom.contains(active) ? this.#spotOf(active) : null
    this.#drafts.cancel()
    this.#closing = []
    this.#drafts.flush()
    const edits = this.#closing
    this.#closing = null
    const text = this.#node.textContent
    this.#destroyed = true
    this.#toggle.removeEventListener('click', this.#onToggle)
    this.#toggle.parentElement?.removeEventListener(
      'keydown',
      this.#onHeaderKey
    )
    this.#sourceHost.removeEventListener('focusout', this.#onSourceBlur)
    this.dom.removeEventListener('focusin', this.#onFocusIn)
    this.#app?.unmount()
    this.#app = null
    this.#code?.destroy()
    this.#code = null
    this.#options.onDestroy?.(this)
    if (edits.length === 0 && !spot) return
    // Not in a microtask: WebKit runs the microtasks while the update
    // parses the icons of a new view, so a microtask can run in the middle
    // of the update.
    const later =
      this.#options.afterUpdate ??
      ((task: () => void) => void Promise.resolve().then(task))
    later(() => {
      const written: PropertyEdit[] = []
      try {
        if (edits.length > 0) this.#writeLater(edits, text, written)
      } finally {
        if (spot?.kind === 'table')
          this.#giveFocusBack(this.#afterEdits(spot, written))
        else if (spot) this.#giveFocusBack(spot)
      }
    })
  }
}
