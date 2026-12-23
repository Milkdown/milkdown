import { Icon } from '@milkdown/kit/component'
import { browser } from '@milkdown/kit/prose'
import clsx from 'clsx'
import {
  computed,
  defineComponent,
  h,
  inject,
  nextTick,
  onBeforeUnmount,
  onBeforeUpdate,
  onMounted,
  onUpdated,
  provide,
  ref,
  shallowReactive,
  watch,
  type InjectionKey,
  type PropType,
  type ShallowRef,
} from 'vue'

import type {
  InvalidReason,
  ListItem,
  Property,
  PropertyEdit,
  PropertyType,
} from './model'

import { clearIcon, dragHandleIcon, plusIcon, removeIcon } from '../../../icons'
import { keepAlive } from '../../../utils/keep-alive'
import {
  autoScroll,
  grabCursor,
  lineAt,
  rowBox,
  scrollerOf,
  scrollStep,
  slotAt,
  type AutoScroll,
} from './drag'
import { TYPE_ICONS, TypeMenu } from './type-menu'

keepAlive(h)

/// The texts of the table of properties. A `{key}` in a text is the key
/// of the property.
export interface PropertiesTexts {
  /// The name of the table.
  label: string
  /// The text of a table with no property, in a read-only editor.
  empty: string
  /// The text of the button that adds a property.
  addProperty: string
  /// The placeholder and the name of the field of the name of a property.
  propertyName: string
  /// The name of the button of the type of a property. `{type}` is the
  /// name of its type.
  typeOf: string
  /// The name of the button of the type of a new property.
  newType: string
  /// The name of each type.
  types: Record<PropertyType, string>
  /// The name of the button that removes a property.
  removeProperty: string
  /// The description of the key, which the user can rename.
  renameProperty: string
  /// The message of a name that is empty.
  emptyName: string
  /// The message of a name that another property has.
  duplicateName: string
  /// The message of a name that is too long for YAML.
  longName: string
  /// The message of a change of a property that cannot be written
  /// exactly.
  writeFailed: string
  /// The message of a datetime that cannot be in the frontmatter.
  flowDatetime: string
  /// What a screen reader says when a property is added.
  added: string
  /// What a screen reader says when a property is removed.
  removed: string
  /// The name of the handle that moves a property.
  moveProperty: string
  /// The description of the handle that moves a property: the keys that
  /// move it.
  moveHint: string
  /// What a screen reader says when a property is picked up with the
  /// keys, as it moves, when it is moved, and when it is not. A
  /// `{position}` is the place of the property, from 1, and `{total}` is
  /// the count of properties.
  pickedUp: string
  moving: string
  moved: string
  moveCanceled: string
  moveFirst: string
  moveLast: string
  /// The message of a move that cannot take the comments of the property
  /// with it.
  moveComment: string
  /// The message of a number field with text that is not a number.
  invalidNumber: string
  /// The message of a date field with a date that is not complete.
  invalidDate: string
  /// The placeholder and the name of the field that adds an item.
  addItem: string
  /// The name of the button that removes an item. `{item}` is its text.
  removeItem: string
  /// The name of the field of an item. `{index}` is its number, from 1.
  listItem: string
  /// The message of a field whose value changed elsewhere while it has
  /// text that is not written.
  changed: string
}

/// What the table shows.
export interface TableState {
  properties: Property[]
  editable: boolean
}

/// What became of a commit.
export type CommitResult =
  /// It was written, or there was nothing to write.
  | 'done'
  /// The input does not fit the type.
  | 'invalid'
  /// The change is not valid for this reason, such as a key that is
  /// there already.
  | InvalidReason
  /// The property changed after the field was drawn. The field shows the
  /// new value.
  | 'stale'
  /// It could not be written. For a value, the view shows the source.
  /// For a change of a whole property, the table stays and shows why.
  | 'failed'

type Commit = (edit: PropertyEdit) => CommitResult

/// The fields that have text that is not written. `flush` writes it.
/// The view calls it before the table goes, so that no text is lost.
/// `cancel` stops a move of a row that is in progress. The view calls it
/// when the table hides or cannot change the text.
export interface Drafts {
  flush: () => void
  cancel: () => void
}

// What the table gives to its fields.
interface TableContext {
  /// Add a function that writes the text of a field that is not written.
  /// It gives the function that removes it.
  addDraft: (save: () => void) => () => void
  /// Whether the table draws its rows again now. A row that moves can
  /// lose the focus for a moment. Its fields do not write their text
  /// then: the table gives the focus back.
  moving: () => boolean
}

const TABLE: InjectionKey<TableContext> = Symbol('frontmatter-table')

// The element with the focus, also in a shadow root.
export function deepActive(doc: Document) {
  let active = doc.activeElement
  while (active?.shadowRoot?.activeElement)
    active = active.shadowRoot.activeElement
  return active
}

// Whether the table draws its rows again now. A blur then is not the
// user.
function useMoving() {
  const table = inject(TABLE, null)
  return () => table?.moving() ?? false
}

// Write the text of a field when the table goes.
function useFlush(save: () => void) {
  const table = inject(TABLE, null)
  let remove: (() => void) | undefined
  onMounted(() => {
    remove = table?.addDraft(save)
  })
  onBeforeUnmount(() => remove?.())
}

/// Whether a key is undo or redo: `Mod-z`, `Shift-Mod-z` or `Mod-y`.
export function isHistoryKey(event: KeyboardEvent) {
  const mod = browser.mac ? event.metaKey : event.ctrlKey
  if (!mod || event.altKey) return false
  const key = event.key.toLowerCase()
  return key === 'z' || key === 'y'
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)

// The text of a field, kept apart from the value until it is committed.
// A new value from elsewhere replaces it only when it is not edited, so a
// field that is being edited keeps what was typed. After a commit, the
// field shows the value again, in the form that the table reads.
function useDraft(value: () => string) {
  const draft = ref(value())
  watch(value, (next, prev) => {
    if (draft.value === prev) draft.value = next
  })
  const dirty = computed(() => draft.value !== value())
  const revert = () => {
    draft.value = value()
  }
  return { draft, dirty, revert, sync: revert }
}

// The keys of a text field: Enter commits, Escape drops what was typed.
// `lines` lets Shift-Enter make a line break.
function textKeys(
  save: (event: KeyboardEvent) => void,
  revert: () => boolean,
  lines: boolean
) {
  return (event: KeyboardEvent) => {
    if (event.isComposing) return
    if (event.key === 'Enter' && !(lines && event.shiftKey)) {
      event.preventDefault()
      save(event)
    } else if (event.key === 'Escape' && revert()) {
      event.preventDefault()
    }
  }
}

const fieldProps = {
  property: { type: Object as PropType<Property>, required: true as const },
  id: { type: String, required: true as const },
  keyId: { type: String, required: true as const },
  texts: { type: Object as PropType<PropertiesTexts>, required: true as const },
  editable: { type: Boolean, required: true as const },
  /// The value changed elsewhere to another type while the field has
  /// text that is not written.
  changed: { type: Boolean, default: false },
  onCommit: { type: Function as PropType<Commit>, required: true as const },
  /// Keep the field of the row while it has text that is not written.
  onHold: {
    type: Function as PropType<(property: Property | null) => void>,
    required: true as const,
  },
}

// A field for a text, a number, a date or a datetime. It commits on
// Enter and when it loses the focus.
const InputField = defineComponent({
  props: fieldProps,
  setup(props) {
    const property = () => props.property
    const shown = () => {
      const p = property()
      if (p.type === 'text') return p.text
      if (p.type === 'checkbox' || p.type === 'list') return ''
      return p.value
    }
    const { draft, dirty, revert, sync } = useDraft(shown)
    // The input does not fit the type, or the text cannot have it.
    const invalid = ref(false)
    const refused = ref(false)
    watch(dirty, (value) => props.onHold(value ? props.property : null))
    onBeforeUnmount(() => props.onHold(null))
    const moving = useMoving()
    const fieldRef = ref<HTMLInputElement | HTMLTextAreaElement>()
    // The browser rejected the last input. Firefox clears `badInput` of a
    // date that is not complete before the blur, so the field keeps what
    // the input said.
    let rejected = false

    // Enter, the blur and the flush use the same rule. The browser gives
    // an empty value for an input that it rejects, such as `3e` in a
    // number: the input shows the error, and writes nothing.
    const save = () => {
      // A read-only editor keeps the text. It is written when the editor
      // is editable again.
      if (!props.editable) return
      if (rejected || fieldRef.value?.validity?.badInput) {
        invalid.value = true
        return
      }
      if (!dirty.value) {
        invalid.value = false
        refused.value = false
        return
      }
      const { key, type } = property()
      const kind = type as 'text' | 'number' | 'date' | 'datetime'
      const result = props.onCommit({ kind, key, text: draft.value })
      invalid.value = result === 'invalid'
      refused.value = result === 'flow'
      if (!invalid.value && !refused.value) sync()
    }
    // A flush writes nothing for an input that was refused, until the
    // user types again: the field keeps it, with its error.
    useFlush(() => {
      if (!invalid.value && !refused.value) save()
    })

    return () => {
      const p = property()
      const error = invalid.value || refused.value
      const message = invalid.value
        ? p.type === 'number'
          ? props.texts.invalidNumber
          : props.texts.invalidDate
        : refused.value
          ? props.texts.flowDatetime
          : props.changed
            ? props.texts.changed
            : ''
      const messageId = `${props.id}-message`
      const common = {
        id: props.id,
        class: 'frontmatter-input',
        'aria-labelledby': props.keyId,
        'data-primary': '',
        'data-dirty': dirty.value ? 'true' : undefined,
        disabled: !props.editable,
        value: draft.value,
        autocomplete: 'off',
        'aria-invalid': error ? ('true' as const) : undefined,
        'aria-describedby': message ? messageId : undefined,
        onBlur: () => {
          if (!moving()) save()
        },
      }
      const onInput = (event: Event) => {
        const target = event.target as HTMLInputElement
        draft.value = target.value
        rejected = target.validity?.badInput ?? false
        invalid.value = false
        refused.value = false
      }
      let control
      if (p.type === 'text') {
        control = (
          <textarea
            {...common}
            ref={fieldRef}
            class={clsx('frontmatter-input', p.multiline && 'multiline')}
            rows={draft.value.split('\n').length}
            onInput={onInput}
            onKeydown={textKeys(
              save,
              () => {
                const had = dirty.value
                revert()
                return had
              },
              true
            )}
          />
        )
      } else {
        const type =
          p.type === 'number'
            ? 'number'
            : p.type === 'date'
              ? 'date'
              : 'datetime-local'
        control = (
          <input
            {...common}
            ref={fieldRef}
            type={type}
            step={
              p.type === 'number'
                ? 'any'
                : p.type === 'datetime' && p.value.length > 16
                  ? '1'
                  : undefined
            }
            onInput={onInput}
            onKeydown={textKeys(
              save,
              () => {
                const had = dirty.value || invalid.value
                revert()
                rejected = false
                invalid.value = false
                refused.value = false
                return had
              },
              false
            )}
          />
        )
      }
      return [
        control,
        message ? (
          <span
            id={messageId}
            class={clsx('frontmatter-message', !error && 'changed')}
            role={error ? 'alert' : 'status'}
          >
            {message}
          </span>
        ) : null,
      ]
    }
  },
})

const CheckboxField = defineComponent({
  props: fieldProps,
  setup(props) {
    return () => {
      const p = props.property as Extract<Property, { type: 'checkbox' }>
      return (
        <input
          id={props.id}
          type="checkbox"
          class="frontmatter-checkbox"
          aria-labelledby={props.keyId}
          data-primary=""
          checked={p.value}
          disabled={!props.editable}
          onChange={(event: Event) => {
            const input = event.target as HTMLInputElement
            const result = props.onCommit({
              kind: 'checkbox',
              key: p.key,
              checked: input.checked,
            })
            // The box shows the value of the document.
            if (result !== 'done') input.checked = p.value
          }}
        />
      )
    }
  },
})

// The field of one item of a list. It commits on Enter and on blur. An
// empty item is removed.
const ItemField = defineComponent({
  props: {
    item: { type: Object as PropType<ListItem>, required: true },
    index: { type: Number, required: true },
    name: { type: String, required: true },
    editable: { type: Boolean, required: true },
    /// The message for an item that changed elsewhere while the field
    /// has text that is not written.
    changed: { type: String, required: true },
    /// `from` is the text of the item when the user started to edit it.
    onSave: {
      type: Function as PropType<(text: string, from: string) => CommitResult>,
      required: true,
    },
  },
  setup(props) {
    const { draft, dirty, revert, sync } = useDraft(() => props.item.text)
    // The fields of a list are in the order of the items. When the list
    // changes elsewhere, a field with text that is not written can be at
    // another item. The text is then not written.
    let from = props.item.text
    const stale = ref(false)
    const moving = useMoving()
    const save = () => {
      if (!props.editable || !dirty.value) return
      stale.value = props.onSave(draft.value, from) === 'stale'
      if (!stale.value) sync()
    }
    useFlush(save)
    return () => (
      <input
        type="text"
        class="frontmatter-item-input"
        value={draft.value}
        size={Math.max(1, draft.value.length)}
        disabled={!props.editable}
        aria-label={props.name}
        aria-invalid={stale.value ? 'true' : undefined}
        title={stale.value ? props.changed : undefined}
        autocomplete="off"
        data-dirty={dirty.value ? 'true' : undefined}
        onInput={(event: Event) => {
          if (!dirty.value) from = props.item.text
          draft.value = (event.target as HTMLInputElement).value
          stale.value = false
        }}
        onBlur={() => {
          if (!moving()) save()
        }}
        onKeydown={textKeys(
          save,
          () => {
            const had = dirty.value
            revert()
            stale.value = false
            return had
          },
          false
        )}
      />
    )
  },
})

const ListField = defineComponent({
  props: fieldProps,
  setup(props) {
    const added = ref('')
    const list = () => props.property as Extract<Property, { type: 'list' }>
    const moving = useMoving()

    const add = () => {
      if (!props.editable || added.value === '') return
      const result = props.onCommit({
        kind: 'addItem',
        key: list().key,
        text: added.value,
      })
      if (result !== 'invalid') added.value = ''
    }
    useFlush(add)

    const removeItem = (index: number, event: Event) => {
      const button = event.currentTarget as HTMLElement
      const container = button.closest('.frontmatter-list')
      props.onCommit({ kind: 'removeItem', key: list().key, index })
      // The focus goes to the item that takes the place of the removed
      // one, or to the field that adds one.
      requestAnimationFrame(() => {
        const items = container?.querySelectorAll<HTMLElement>(
          '.frontmatter-item-input'
        )
        const next =
          items?.[index] ??
          container?.querySelector<HTMLElement>('.frontmatter-item-add')
        if (next && !next.isConnected) return
        next?.focus()
      })
    }

    return () => {
      const p = list()
      const { texts, editable } = props
      return (
        <div
          class="frontmatter-list"
          role="group"
          aria-labelledby={props.keyId}
        >
          {p.value.map((item, index) => {
            const name = fill(texts.listItem, { index: String(index + 1) })
            // An empty item is named by its place.
            const remove = fill(texts.removeItem, {
              item: item.text === '' ? name : item.text,
            })
            return (
              <span class="frontmatter-item" key={index}>
                <ItemField
                  item={item}
                  index={index}
                  name={name}
                  editable={editable}
                  changed={texts.changed}
                  onSave={(text: string, from: string) =>
                    props.onCommit({
                      kind: 'item',
                      key: p.key,
                      index,
                      text,
                      from,
                    })
                  }
                />
                {editable ? (
                  <button
                    type="button"
                    class="frontmatter-item-remove"
                    aria-label={remove}
                    title={remove}
                    onClick={(event: Event) => removeItem(index, event)}
                  >
                    <Icon icon={clearIcon} />
                  </button>
                ) : null}
              </span>
            )
          })}
          {editable ? (
            <input
              id={props.id}
              type="text"
              class="frontmatter-item-add"
              data-primary=""
              data-dirty={added.value ? 'true' : undefined}
              value={added.value}
              placeholder={texts.addItem}
              aria-label={texts.addItem}
              autocomplete="off"
              onInput={(event: Event) => {
                added.value = (event.target as HTMLInputElement).value
              }}
              onBlur={() => {
                if (!moving()) add()
              }}
              onKeydown={textKeys(
                add,
                () => {
                  const had = added.value !== ''
                  added.value = ''
                  return had
                },
                false
              )}
            />
          ) : null}
        </div>
      )
    }
  },
})

const FIELDS = {
  text: InputField,
  number: InputField,
  date: InputField,
  datetime: InputField,
  checkbox: CheckboxField,
  list: ListField,
}

// Why a name cannot be written: a reason of the model, or a change
// that cannot be written exactly.
type NameError = 'empty' | 'exists' | 'long' | 'failed'

// How the field of a name is left: with Enter, with Tab to the next
// control, with the focus that goes elsewhere, or with the table that
// goes.
type NameSave = 'enter' | 'tab' | 'blur' | 'flush'

// The field of the name of a property: a new name, or a rename. It takes
// the focus when it shows. Enter, Tab and blur save the name, and Escape
// drops it. A name that cannot be written shows an error, and the field
// keeps the name and the focus.
const NameField = defineComponent({
  props: {
    id: { type: String, required: true },
    texts: { type: Object as PropType<PropertiesTexts>, required: true },
    initial: { type: String, default: '' },
    /// A read-only editor keeps the name, and does not save it.
    disabled: { type: Boolean, default: false },
    /// Save the name. `next` is the element that takes the focus after a
    /// blur. It gives why the name cannot be written, or `null`.
    onSave: {
      type: Function as PropType<
        (name: string, how: NameSave, next: Element | null) => NameError | null
      >,
      required: true,
    },
    onCancel: { type: Function as PropType<() => void>, required: true },
    /// Whether the focus that goes to `next` stays with the field, such
    /// as on the type of a new property. Then the name is not saved.
    stays: {
      type: Function as PropType<(next: Element | null) => boolean>,
      default: () => false,
    },
  },
  setup(props) {
    const name = ref(props.initial)
    const error = ref<NameError | null>(null)
    const input = ref<HTMLInputElement>()
    const moving = useMoving()
    onMounted(() => {
      input.value?.focus()
      input.value?.select()
    })
    const save = (how: NameSave, next: Element | null = null) => {
      if (props.disabled) return
      error.value = props.onSave(name.value, how, next)
    }
    useFlush(() => save('flush'))

    return () => {
      const { texts } = props
      const messageId = `${props.id}-message`
      const message = error.value
        ? {
            empty: texts.emptyName,
            exists: texts.duplicateName,
            long: texts.longName,
            failed: texts.writeFailed,
          }[error.value]
        : ''
      return [
        <input
          ref={input}
          id={props.id}
          type="text"
          class="frontmatter-key-input"
          value={name.value}
          disabled={props.disabled}
          placeholder={texts.propertyName}
          aria-label={texts.propertyName}
          aria-invalid={error.value ? 'true' : undefined}
          aria-describedby={message ? messageId : undefined}
          data-dirty={name.value !== props.initial ? 'true' : undefined}
          autocomplete="off"
          spellcheck={false}
          onInput={(event: Event) => {
            name.value = (event.target as HTMLInputElement).value
            error.value = null
          }}
          onKeydown={(event: KeyboardEvent) => {
            if (event.isComposing) return
            if (event.key === 'Enter') {
              event.preventDefault()
              save('enter')
            } else if (event.key === 'Tab' && !event.shiftKey) {
              // The table gives the focus to the next control after the
              // name is saved: the row is drawn again.
              event.preventDefault()
              event.stopPropagation()
              save('tab')
            } else if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              props.onCancel()
            }
          }}
          onBlur={(event: FocusEvent) => {
            const next = event.relatedTarget as Element | null
            if (!moving() && !props.stays(next)) save('blur', next)
          }}
        />,
        message ? (
          <span id={messageId} class="frontmatter-message" role="alert">
            {message}
          </span>
        ) : null,
      ]
    }
  },
})

// The elements that the keys move between, in a row.
const FOCUSABLE =
  'input:not([disabled]), textarea:not([disabled]), button:not([disabled])'

// Whether the up and down arrows move to the next row from this element.
// A number, a date and a datetime use the arrows for their value. A text
// with lines moves when the caret is on its first or last line.
function arrowLeaves(target: HTMLElement, down: boolean) {
  if (target instanceof HTMLTextAreaElement) {
    const { selectionStart, selectionEnd, value } = target
    if (selectionStart !== selectionEnd) return false
    return down
      ? !value.slice(selectionEnd).includes('\n')
      : !value.slice(0, selectionStart).includes('\n')
  }
  if (target instanceof HTMLButtonElement) return true
  if (target instanceof HTMLInputElement)
    return target.type === 'checkbox' || target.type === 'text'
  return false
}

// The selection of a text field, or `null`.
type FieldSelection = [number, number, 'forward' | 'backward' | 'none']

function selectionOf(element: HTMLElement): FieldSelection | null {
  if (
    !(element instanceof HTMLInputElement) &&
    !(element instanceof HTMLTextAreaElement)
  )
    return null
  try {
    const { selectionStart, selectionEnd, selectionDirection } = element
    if (selectionStart == null || selectionEnd == null) return null
    return [selectionStart, selectionEnd, selectionDirection ?? 'none']
  } catch {
    // A field such as a number has no selection.
    return null
  }
}

function select(element: HTMLElement, selection: FieldSelection) {
  try {
    ;(element as HTMLInputElement).setSelectionRange(...selection)
  } catch {
    // The field has no selection.
  }
}

/// Where the focus goes after a change: a part of the row of a key, or of
/// the row at an index, else the button that adds a property. The part
/// `item` is the field of the item at `item` in a list. When the list has
/// no such item, it is the value of the row. `fresh` is for the row of a
/// new property: `key` is the name in its field, which is not written yet.
export interface FocusTarget {
  key?: string
  index?: number
  part: 'handle' | 'key' | 'value' | 'type' | 'remove' | 'item'
  item?: number
  fresh?: boolean
}

const PARTS: Record<FocusTarget['part'], string> = {
  handle: '.frontmatter-handle',
  key: '.frontmatter-key-name',
  value: '[data-primary]:not([disabled])',
  type: '.frontmatter-type',
  remove: '.frontmatter-remove',
  item: '.frontmatter-item-input:not([disabled])',
}

// The part of a row that an element is in.
function partOf(element: Element): FocusTarget['part'] {
  if (element.closest('.frontmatter-handle')) return 'handle'
  if (element.closest('.frontmatter-type-menu')) return 'type'
  if (element.closest('.frontmatter-remove')) return 'remove'
  if (element.closest('.frontmatter-key-name, .frontmatter-key-input'))
    return 'key'
  if (element.closest('.frontmatter-item-input')) return 'item'
  return 'value'
}

// The rows of the properties of a table, in order. The row of a new
// property has no key.
function rowsOf(table: Element) {
  return [
    ...table.querySelectorAll<HTMLElement>('.frontmatter-property'),
  ].filter((row) => row.dataset.key != null)
}

/// The part of a row of a table that has `element`, or `null` when it is
/// in no row of a property. In the row of a new property, it is the key
/// of the row that the name in the field makes.
export function focusTargetOf(element: Element): FocusTarget | null {
  const row = element.closest<HTMLElement>('.frontmatter-property')
  if (!row) return null
  const part = partOf(element)
  const key = row.dataset.key
  if (key == null) {
    const name = row.querySelector<HTMLInputElement>('.frontmatter-key-input')
    if (!name || name.value.trim() === '') return null
    return { key: name.value.trim(), part: 'key', fresh: true }
  }
  if (part !== 'item') return { key, part }
  const items = [...row.querySelectorAll('.frontmatter-item-input')]
  return { key, part, item: items.indexOf(element) }
}

/// The element of `table` that `target` names. When there is no such
/// element, it is the button that adds a property.
export function findFocusTarget(
  table: Element,
  target: FocusTarget | null
): HTMLElement | null {
  const rows = rowsOf(table)
  let row: HTMLElement | undefined
  if (target?.key != null)
    row = rows.find((row) => row.dataset.key === target.key)
  else if (target?.index != null)
    row = rows[target.index] ?? rows[target.index - 1]
  return (
    (target && row && partIn(row, target)) ??
    table.querySelector<HTMLElement>('.frontmatter-add')
  )
}

// The element of the part of `row` that `target` names.
function partIn(row: Element, target: FocusTarget): HTMLElement | null {
  if (target.part !== 'item')
    return row.querySelector<HTMLElement>(PARTS[target.part])
  return (
    row.querySelectorAll<HTMLElement>(PARTS.item)[target.item ?? -1] ??
    row.querySelector<HTMLElement>(PARTS.value)
  )
}

// The name error of the result of a commit of a name, or `null` when the
// name is written or there is nothing to write.
function nameError(result: CommitResult): NameError | null {
  switch (result) {
    case 'done':
    case 'stale':
      return null
    case 'empty':
    case 'exists':
    case 'long':
      return result
    default:
      return 'failed'
  }
}

// A change of a row that cannot be written: its control, and why.
interface RowError {
  key: string
  part: 'handle' | 'type' | 'remove'
  reason: 'flow' | 'comment' | 'failed'
}

/// The table of the properties of a frontmatter. Each property is a row
/// with a handle that moves it, a button of its type, its key and a field
/// for its value, and a button that removes it. A button under the rows
/// adds a property.
///
/// - A drag of the handle with a pointer moves the row. A line shows its
///   new place, and the area that scrolls scrolls at its edges. `Escape`
///   cancels the drag. On the handle, `Alt-ArrowUp` and `Alt-ArrowDown`
///   move the row by one. `Space` or `Enter` picks the row up, the arrows
///   choose its place, and `Space` or `Enter` drops it. A drop at the same
///   place writes nothing. A move keeps the text of the fields that is not
///   written, and their focus.
///
/// - The button of the type opens the menu of the types.
/// - A click on the key, or `Enter` or `F2` on it, shows a field to
///   rename it.
/// - A new property is a row with a field for its name and a button of
///   its type. `Enter` or `Tab` adds it with one change, and the focus
///   goes to its value. A blur adds it too, and the focus stays where it
///   goes. `Escape` or an empty name drops it.
/// - A change that cannot be written shows why in its row. The table
///   stays, and the text does not change.
///
/// A read-only table has none of these buttons and no handles. A field of
/// a name keeps its text while the editor is read-only.
export const PropertiesTable = defineComponent({
  props: {
    state: {
      type: Object as PropType<ShallowRef<TableState>>,
      required: true,
    },
    texts: { type: Object as PropType<PropertiesTexts>, required: true },
    onCommit: { type: Function as PropType<Commit>, required: true },
    /// Give the focus to the body of the document.
    onLeave: { type: Function as PropType<() => void>, required: true },
    /// Run a key of undo or redo with the keys of the editor. It gives
    /// whether the editor handled it.
    onHistory: {
      type: Function as PropType<(event: KeyboardEvent) => boolean>,
      required: true,
    },
    /// Gets the object that writes the text that is not written.
    drafts: { type: Object as PropType<Drafts>, required: true },
  },
  setup(props) {
    // Ids for the labels, apart from any other table on the page.
    const prefix = `milkdown-frontmatter-${Math.random().toString(36).slice(2, 9)}`

    const saves = new Set<() => void>()
    // The table draws its rows again: see `moving` of the context.
    let moving = false
    provide(TABLE, {
      addDraft: (save) => {
        saves.add(save)
        return () => saves.delete(save)
      },
      moving: () => moving,
    })
    props.drafts.flush = () => {
      for (const save of saves) save()
    }

    // The properties that a field keeps while it has text that is not
    // written, by key. A change of the type elsewhere does not remove the
    // field, so the focus and the text stay.
    const held = shallowReactive(new Map<string, Property>())

    // The new property that has a row, with the type that it gets.
    const adding = ref<{ type: PropertyType } | null>(null)
    // The key that has a field to rename it.
    const renaming = ref<string | null>(null)
    // The change of a row that cannot be written.
    const rowError = ref<RowError | null>(null)
    // The keys that a rename changed, from the old key to the new one,
    // until the table is drawn again.
    const renames = new Map<string, string>()
    // The text of the live region.
    const announcement = ref('')
    const root = ref<HTMLElement>()
    const newRow = ref<HTMLElement>()

    // A field of a rename stays while its key is there. A new text clears
    // the error of a row.
    watch(
      () => props.state.value,
      ({ properties, editable }) => {
        rowError.value = null
        const has = (key: string) =>
          properties.some((property) => property.key === key)
        if (renaming.value != null && !has(renaming.value))
          renaming.value = null
        // A move stays while its key is there. A place that is not there
        // anymore is found again: from the pointer after the rows are
        // drawn, or the place of the row for the keys.
        const current = drag.value
        if (!current) return
        if (!editable || !has(current.key)) cancelDrag(true)
        else if (current.before != null && !has(current.before)) {
          if (current.mode === 'keyboard') {
            const index = properties.findIndex((p) => p.key === current.key)
            current.before = properties[index + 1]?.key ?? null
          }
        }
        // The place of a row that is picked up with the keys can change:
        // say it again.
        if (drag.value?.mode === 'keyboard') {
          const index = indexAt(current.key, current.before)
          if (index != null) sayMove(props.texts.moving, current.key, index)
        }
      }
    )

    const isEditable = () => props.state.value.editable
    const exists = (key: string) =>
      props.state.value.properties.some((property) => property.key === key)

    const announce = (text: string) => {
      announcement.value = ''
      void nextTick(() => {
        announcement.value = text
      })
    }

    // The focus goes to a part of this table after it is drawn. A focus
    // that the user put outside of the table stays there.
    const focusLater = (target: FocusTarget | null) => {
      void nextTick(() => {
        const table = root.value
        if (!table) return
        const active = deepActive(table.ownerDocument)
        if (
          active &&
          active !== table.ownerDocument.body &&
          !table.contains(active)
        )
          return
        findFocusTarget(table, target)?.focus()
      })
    }

    // Only Enter and Tab move the focus. After a blur, it stays where the
    // user put it.
    const moves = (how: NameSave) => how === 'enter' || how === 'tab'

    const startAdd = () => {
      adding.value = { type: 'text' }
    }

    const cancelAdd = (focus: boolean) => {
      adding.value = null
      if (focus) focusLater(null)
    }

    const saveNew = (name: string, how: NameSave): NameError | null => {
      const draft = adding.value
      if (!draft || !isEditable()) return null
      const key = name.trim()
      if (key === '') {
        cancelAdd(moves(how))
        return null
      }
      if (exists(key)) return 'exists'
      const result = props.onCommit({
        kind: 'addProperty',
        key,
        type: draft.type,
      })
      const error = nameError(result)
      if (error) return error
      adding.value = null
      if (result !== 'done' || how === 'flush') return null
      announce(fill(props.texts.added, { key }))
      if (moves(how)) focusLater({ key, part: 'value' })
      return null
    }

    const startRename = (key: string) => {
      rowError.value = null
      renaming.value = key
    }

    const saveName = (
      key: string,
      name: string,
      how: NameSave,
      next: Element | null
    ): NameError | null => {
      if (renaming.value !== key || !isEditable()) return null
      // A name with no edit is not a rename, also when the key has spaces
      // at its ends.
      const newName = name === key ? key : name.trim()
      let target = key
      if (newName === '') {
        // Enter shows the error. Else the old name stays.
        if (how === 'enter') return 'empty'
      } else if (newName !== key) {
        if (exists(newName)) return 'exists'
        const result = props.onCommit({ kind: 'rename', key, name: newName })
        const error = nameError(result)
        if (error) return error
        if (result === 'done') {
          target = newName
          renames.set(key, newName)
          const hold = held.get(key)
          held.delete(key)
          if (hold) held.set(newName, { ...hold, key: newName })
        }
      }
      renaming.value = null
      if (how === 'enter') focusLater({ key: target, part: 'key' })
      else if (how === 'tab') focusLater({ key: target, part: 'value' })
      else if (target !== key && next && rowOf(key)?.contains(next))
        // The row of a new key is drawn again before the focus gets to
        // where the user put it in the row: it goes to that part again.
        focusLater({ ...focusTargetOf(next), key: target, part: partOf(next) })
      return null
    }

    const cancelRename = (key: string) => {
      renaming.value = null
      focusLater({ key, part: 'key' })
    }

    const remove = (key: string, index: number) => {
      rowError.value = null
      const result = props.onCommit({ kind: 'removeProperty', key })
      if (result !== 'done') {
        if (result === 'failed')
          rowError.value = { key, part: 'remove', reason: 'failed' }
        return
      }
      held.delete(key)
      announce(fill(props.texts.removed, { key }))
      focusLater({ index, part: 'key' })
    }

    const changeType = (key: string, type: PropertyType) => {
      rowError.value = null
      const result = props.onCommit({ kind: 'changeType', key, type })
      if (result === 'failed' || result === 'flow')
        rowError.value = { key, part: 'type', reason: result }
      focusLater({ key, part: 'type' })
    }

    const chooseNewType = (type: PropertyType) => {
      adding.value = { type }
      void nextTick(() =>
        newRow.value
          ?.querySelector<HTMLElement>('.frontmatter-key-input')
          ?.focus()
      )
    }

    // A move of a row. `before` is the key of the row that the row goes
    // before, or `null` for after the last row. The place is a key, so
    // that a change of the text elsewhere does not change it. A drag with
    // the pointer is `active` when the pointer moved far enough.
    const drag = ref<{
      key: string
      mode: 'pointer' | 'keyboard'
      before: string | null
      active: boolean
    } | null>(null)
    // The line between the rows where the row goes, and the ghost of the
    // row at the pointer, from the top of the table.
    const indicator = ref<number | null>(null)
    const ghost = ref<number | null>(null)
    // The pointer of a drag.
    let pointer: {
      x: number
      y: number
      scroll: AutoScroll | null
      cursor: (() => void) | null
      stop: () => void
    } | null = null

    const keys = () =>
      props.state.value.properties.map((property) => property.key)

    // The index that a row gets at a place, or `null` when the row or
    // the place is not there.
    const indexAt = (key: string, before: string | null) => {
      const list = keys()
      const from = list.indexOf(key)
      const slot = before == null ? list.length : list.indexOf(before)
      if (from < 0 || slot < 0) return null
      return slot > from ? slot - 1 : slot
    }

    const sayMove = (text: string, key: string, index: number) =>
      announce(
        fill(text, {
          key,
          position: String(index + 1),
          total: String(props.state.value.properties.length),
        })
      )

    // A row at the first or the last place cannot go further.
    const sayEnd = (key: string, first: boolean) =>
      announce(
        fill(first ? props.texts.moveFirst : props.texts.moveLast, { key })
      )

    // Show the line at the place of the move, but not at the place of
    // the row itself, and the ghost at the pointer.
    const layout = () => {
      const current = drag.value
      const table = root.value
      if (!current || !table || !current.active) {
        indicator.value = null
        ghost.value = null
        return
      }
      const rows = keyRows()
      const list = rows.map((row) => row.dataset.key)
      const from = list.indexOf(current.key)
      const slot =
        current.before == null ? rows.length : list.indexOf(current.before)
      const top = table.getBoundingClientRect().top
      indicator.value =
        from < 0 || slot < 0 || slot === from || slot === from + 1
          ? null
          : lineAt(rows, slot) - top
      // The ghost stays in the rows, so that it does not make the page
      // longer.
      const { top: first, bottom: last } = span()
      ghost.value =
        current.mode === 'pointer' && pointer
          ? Math.min(Math.max(pointer.y, first), last) - top
          : null
    }

    // The top of the first row and the bottom of the last row.
    const span = () => {
      const rows = keyRows()
      const first = rows[0]
      const last = rows.at(-1)
      if (!first || !last) return { top: 0, bottom: 0 }
      return { top: rowBox(first).top, bottom: rowBox(last).bottom }
    }

    const placeFromPointer = () => {
      const current = drag.value
      if (!current || !pointer) return
      const rows = keyRows()
      current.before = rows[slotAt(rows, pointer.y)]?.dataset.key ?? null
    }

    const endDrag = () => {
      pointer?.stop()
      pointer = null
      drag.value = null
      indicator.value = null
      ghost.value = null
    }

    const cancelDrag = (say: boolean) => {
      const current = drag.value
      endDrag()
      if (say && current?.active)
        announce(fill(props.texts.moveCanceled, { key: current.key }))
    }
    onBeforeUnmount(endDrag)
    props.drafts.cancel = () => cancelDrag(false)

    // Write a move. A move that cannot be written shows why in its row.
    const commitMove = (key: string, index: number, focus: boolean) => {
      rowError.value = null
      const result = props.onCommit({ kind: 'move', key, index })
      if (result === 'done') {
        sayMove(props.texts.moved, key, index)
        if (focus) focusLater({ key, part: 'handle' })
      } else if (result === 'failed' || result === 'comment') {
        rowError.value = { key, part: 'handle', reason: result }
      }
    }

    // Drop a row at its place. The same place writes nothing.
    const drop = (focus: boolean) => {
      const current = drag.value
      if (!current) return
      const index = indexAt(current.key, current.before)
      const from = keys().indexOf(current.key)
      endDrag()
      if (index == null || index === from) {
        announce(fill(props.texts.moveCanceled, { key: current.key }))
        return
      }
      commitMove(current.key, index, focus)
    }

    // The keys of a handle: Alt with an arrow moves the row by one. Space
    // or Enter picks the row up, the arrows move its place, Space or
    // Enter drops it, and Escape cancels.
    const onHandleKey = (key: string, event: KeyboardEvent) => {
      if (event.isComposing || !isEditable()) return
      if (event.ctrlKey || event.metaKey || event.shiftKey) return
      const current = drag.value
      const picked = current?.mode === 'keyboard' && current.key === key
      const arrow = event.key === 'ArrowUp' || event.key === 'ArrowDown'
      const step = event.key === 'ArrowDown' ? 1 : -1
      if (arrow && (picked || event.altKey)) {
        event.preventDefault()
        event.stopPropagation()
        const list = keys()
        if (picked) {
          const index = indexAt(key, current.before)
          if (index == null) return
          const to = index + step
          if (to < 0 || to >= list.length) {
            sayEnd(key, to < 0)
            return
          }
          current.before = list.filter((k) => k !== key)[to] ?? null
          sayMove(props.texts.moving, key, to)
          return
        }
        if (current) return
        const from = list.indexOf(key)
        const to = from + step
        if (from < 0) return
        if (to < 0 || to >= list.length) sayEnd(key, to < 0)
        else commitMove(key, to, true)
        return
      }
      if (event.altKey) return
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        if (picked) {
          drop(true)
          return
        }
        if (current) return
        const list = keys()
        const from = list.indexOf(key)
        if (from < 0) return
        rowError.value = null
        drag.value = {
          key,
          mode: 'keyboard',
          before: list[from + 1] ?? null,
          active: true,
        }
        sayMove(props.texts.pickedUp, key, from)
      } else if (event.key === 'Escape' && picked) {
        event.preventDefault()
        event.stopPropagation()
        cancelDrag(true)
      }
    }

    // A row that is picked up with the keys is dropped back when its
    // handle loses the focus. A row that the table draws again can lose
    // the focus for a moment: the table gives it back.
    const onHandleBlur = (key: string) => {
      const current = drag.value
      if (current?.mode !== 'keyboard' || current.key !== key) return
      void nextTick(() => {
        if (drag.value !== current) return
        const handle = rowOf(key)?.querySelector(PARTS.handle)
        if (handle && activeElement() === handle) return
        cancelDrag(true)
      })
    }

    // The pointer must move this far before a press is a drag.
    const THRESHOLD = 4

    // A drag with the pointer: a mouse, a pen or a finger. The press takes
    // no focus, and starts no selection and no drag of the editor. The
    // events of the drag go to the table only, so that the editor does
    // not show its handle of blocks or its drop cursor.
    const onHandlePointerdown = (key: string, event: PointerEvent) => {
      // One drag at a time: a second finger does not start one.
      if (!isEditable() || drag.value || event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const handle = event.currentTarget as HTMLElement
      const doc = handle.ownerDocument
      // The press takes no focus from a field, so that a draft stays.
      // But the press closes an open menu of a type, and the focus in it
      // goes to the handle, so that it does not go to the page. A browser
      // can take that focus before the press gets here: the focus that
      // is nowhere goes to the handle too.
      const active = deepActive(doc)
      const inMenu =
        !!active?.closest('[role="menu"]') && !!root.value?.contains(active)
      if (!active || active === doc.body || inMenu)
        handle.focus({ preventScroll: true })
      const id = event.pointerId
      const start = { x: event.clientX, y: event.clientY }
      try {
        handle.setPointerCapture?.(id)
      } catch {
        // The pointer is not active anymore. The events of the document
        // still end the drag.
      }
      const ours = (e: PointerEvent) => {
        if (e.pointerId !== id) return false
        e.preventDefault()
        e.stopPropagation()
        return true
      }
      const onMove = (e: PointerEvent) => {
        const current = drag.value
        if (!ours(e) || !pointer || !current) return
        pointer.x = e.clientX
        pointer.y = e.clientY
        if (!current.active) {
          const far =
            Math.abs(pointer.x - start.x) >= THRESHOLD ||
            Math.abs(pointer.y - start.y) >= THRESHOLD
          if (!far) return
          current.active = true
          rowError.value = null
          pointer.cursor = grabCursor(handle)
          const scroller = scrollerOf(handle)
          pointer.scroll = autoScroll(
            scroller,
            () => (pointer ? scrollStep(scroller, pointer.y, span()) : 0),
            () => {
              placeFromPointer()
              layout()
            }
          )
        }
        placeFromPointer()
        layout()
        pointer.scroll?.update()
      }
      const onUp = (e: PointerEvent) => {
        if (!ours(e)) return
        if (!drag.value?.active) {
          endDrag()
          return
        }
        if (pointer) pointer.y = e.clientY
        placeFromPointer()
        drop(false)
      }
      const onCancel = (e: PointerEvent) => {
        if (e.pointerId === id) cancelDrag(true)
      }
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        cancelDrag(true)
      }
      // A scroll with the wheel moves the rows under a pointer that does
      // not move. A scroll does not bubble, so the capture gets the one of
      // any element.
      const onScroll = () => {
        if (!drag.value?.active) return
        placeFromPointer()
        layout()
      }
      // The scroll of an element in a shadow root does not get out of it,
      // so the shadow root of the rows and the element that scrolls them
      // have listeners of their own.
      const scrolls = new Set<EventTarget>([
        doc,
        handle.getRootNode(),
        scrollerOf(handle),
      ])
      for (const node of scrolls)
        node.addEventListener('scroll', onScroll, true)
      doc.addEventListener('pointermove', onMove, true)
      doc.addEventListener('pointerup', onUp, true)
      doc.addEventListener('pointercancel', onCancel, true)
      doc.addEventListener('keydown', onKey, true)
      pointer = {
        ...start,
        scroll: null,
        cursor: null,
        stop: () => {
          for (const node of scrolls)
            node.removeEventListener('scroll', onScroll, true)
          doc.removeEventListener('pointermove', onMove, true)
          doc.removeEventListener('pointerup', onUp, true)
          doc.removeEventListener('pointercancel', onCancel, true)
          doc.removeEventListener('keydown', onKey, true)
          pointer?.scroll?.stop()
          pointer?.cursor?.()
          try {
            if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id)
          } catch {
            // The capture is gone already.
          }
        },
      }
      drag.value = { key, mode: 'pointer', before: null, active: false }
    }

    // A field that is drawn again, for a new type or a new key, takes the
    // focus of the part that it replaces. When the row of the focus goes,
    // the focus goes to the next row, or to the button that adds a
    // property.
    let focused: {
      key: string
      index: number
      part: FocusTarget['part']
      item?: number
      element: HTMLElement
      selection: FieldSelection | null
    } | null = null
    const activeElement = () =>
      (root.value?.getRootNode() as Document | ShadowRoot | undefined)
        ?.activeElement ?? null
    // The rows that have a key, in the DOM.
    const keyRows = () => (root.value ? rowsOf(root.value) : [])
    const rowOf = (key: string) =>
      keyRows().find((row) => row.dataset.key === key)
    // Each draw of the rows can move them, for a change of the table or
    // of the text from outside. Only a focus in this table is given back.
    // The first focus stays until the table is drawn.
    onBeforeUpdate(() => {
      moving = true
      if (focused) return
      const active = activeElement() as HTMLElement | null
      if (!active || !root.value?.contains(active)) return
      const row = active.closest<HTMLElement>('.frontmatter-property')
      const key = row?.dataset.key
      focused =
        key == null
          ? null
          : {
              key,
              index: keyRows().indexOf(row!),
              part: partOf(active!),
              item: focusTargetOf(active!)?.item,
              element: active!,
              selection: selectionOf(active!),
            }
    })
    onUpdated(() => {
      moving = false
      if (drag.value) {
        if (drag.value.mode === 'pointer') placeFromPointer()
        layout()
      }
      const target = focused
      focused = null
      const renamed = new Map(renames)
      renames.clear()
      if (target == null || !root.value) return
      const active = activeElement()
      if (active && root.value.contains(active)) return
      // A row that moves keeps its elements, but can lose the focus.
      const { element, selection } = target
      if (element.isConnected && root.value.contains(element)) {
        element.focus({ preventScroll: true })
        if (selection) select(element, selection)
        return
      }
      const key = renamed.get(target.key) ?? target.key
      const row = keyRows().find((row) => row.dataset.key === key)
      if (row) {
        const element =
          partIn(row, target) ?? row.querySelector<HTMLElement>(PARTS.value)
        element?.focus()
        return
      }
      if (isEditable()) focusLater({ index: target.index, part: 'key' })
    })

    const onKeydown = (event: KeyboardEvent) => {
      // The keys of a composition are for the input method.
      if (event.isComposing) return
      const target = event.target as HTMLElement
      if (isHistoryKey(event)) {
        // A field with text that is not committed undoes it on its own.
        // Else the editor undoes its last change.
        if (target.dataset.dirty === 'true') return
        if (props.onHistory(event)) event.preventDefault()
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return

      const table = event.currentTarget as HTMLElement
      const controls = [...table.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (event.key === 'Tab' && !event.shiftKey) {
        if (controls.at(-1) !== target) return
        event.preventDefault()
        props.onLeave()
        return
      }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      const down = event.key === 'ArrowDown'
      if (!arrowLeaves(target, down)) return
      const rows = [
        ...table.querySelectorAll<HTMLElement>('.frontmatter-property'),
      ]
      const row = target.closest<HTMLElement>('.frontmatter-property')
      const index = row ? rows.indexOf(row) : -1
      const next = rows[index + (down ? 1 : -1)]
      if (!next) {
        if (!down) return
        event.preventDefault()
        props.onLeave()
        return
      }
      const control = next.querySelector<HTMLElement>(
        `[data-primary]:not([disabled])`
      )
      if (!control) return
      event.preventDefault()
      control.focus()
    }

    // The key of a row. The fields of the value have the key as their
    // name, by its id. In a rename, a hidden copy of the key keeps the id,
    // so that the name of the value is not the field of the rename.
    const renderKey = (key: string, keyId: string, editable: boolean) => {
      const { texts } = props
      if (renaming.value === key)
        return [
          <span id={keyId} class="frontmatter-key-label" hidden>
            {key}
          </span>,
          <NameField
            key="rename"
            id={`${keyId}-input`}
            texts={texts}
            initial={key}
            disabled={!editable}
            onSave={(name: string, how: NameSave, next: Element | null) =>
              saveName(key, name, how, next)
            }
            onCancel={() => cancelRename(key)}
          />,
        ]
      if (!editable)
        return (
          <span id={keyId} class="frontmatter-key-name" title={key}>
            {key}
          </span>
        )
      const rename = fill(texts.renameProperty, { key })
      return [
        <button
          id={keyId}
          type="button"
          class="frontmatter-key-name"
          title={rename}
          aria-describedby={`${keyId}-rename`}
          onClick={() => startRename(key)}
          onKeydown={(event: KeyboardEvent) => {
            if (event.key !== 'F2') return
            event.preventDefault()
            startRename(key)
          }}
        >
          {key}
        </button>,
        <span id={`${keyId}-rename`} hidden>
          {rename}
        </span>,
      ]
    }

    const renderNew = (type: PropertyType, editable: boolean) => {
      const { texts } = props
      return (
        <div
          ref={newRow}
          key="frontmatter-new"
          class="frontmatter-property frontmatter-new"
          data-type={type}
        >
          <div class="frontmatter-key">
            {editable ? (
              <TypeMenu
                id={`${prefix}-new-types`}
                type={type}
                label={fill(texts.newType, { type: texts.types[type] })}
                names={texts.types}
                onSelect={chooseNewType}
                onEscape={() => cancelAdd(true)}
              />
            ) : (
              <Icon class="frontmatter-type-icon" icon={TYPE_ICONS[type]} />
            )}
            <NameField
              id={`${prefix}-new`}
              texts={texts}
              disabled={!editable}
              onSave={saveNew}
              onCancel={() => cancelAdd(true)}
              stays={(next: Element | null) =>
                !!next && !!newRow.value?.contains(next)
              }
            />
          </div>
          <div class="frontmatter-value" />
        </div>
      )
    }

    return () => {
      const { properties, editable } = props.state.value
      const { texts } = props
      const moved = drag.value?.active ? drag.value : null
      const hintId = `${prefix}-move-hint`
      const ghostOf = moved
        ? properties.find((property) => property.key === moved.key)
        : undefined
      return (
        <div
          ref={root}
          class={clsx(
            'frontmatter-properties-table',
            moved?.mode === 'pointer' && 'dragging'
          )}
          role="group"
          aria-label={texts.label}
          onKeydown={onKeydown}
        >
          {properties.length === 0 && !editable ? (
            <p class="frontmatter-empty">{texts.empty}</p>
          ) : null}
          {properties.map((current, index) => {
            const id = `${prefix}-${index}`
            const keyId = `${id}-key`
            const hold = held.get(current.key)
            const property = hold && hold.type !== current.type ? hold : current
            const { key, type } = property
            const Field = FIELDS[type]
            const error = rowError.value?.key === key ? rowError.value : null
            const errorId = `${id}-error`
            const move = fill(texts.moveProperty, { key })
            return (
              <div
                key={key}
                class="frontmatter-property"
                data-key={key}
                data-type={type}
                data-moving={moved?.key === key ? moved.mode : undefined}
              >
                <div class="frontmatter-key">
                  {editable ? (
                    <button
                      type="button"
                      class="frontmatter-handle"
                      aria-label={move}
                      title={move}
                      aria-describedby={
                        error?.part === 'handle'
                          ? `${hintId} ${errorId}`
                          : hintId
                      }
                      onPointerdown={(event: PointerEvent) =>
                        onHandlePointerdown(key, event)
                      }
                      onKeydown={(event: KeyboardEvent) =>
                        onHandleKey(key, event)
                      }
                      aria-pressed={
                        moved?.key === key && moved.mode === 'keyboard'
                      }
                      onBlur={() => onHandleBlur(key)}
                      onDragstart={(event: DragEvent) => event.preventDefault()}
                      // A long press of a finger does not open a menu.
                      onContextmenu={(event: MouseEvent) =>
                        event.preventDefault()
                      }
                    >
                      <Icon icon={dragHandleIcon} />
                    </button>
                  ) : null}
                  {editable ? (
                    <TypeMenu
                      id={`${id}-types`}
                      describedby={error?.part === 'type' ? errorId : undefined}
                      type={type}
                      label={fill(texts.typeOf, {
                        key,
                        type: texts.types[type],
                      })}
                      names={texts.types}
                      onSelect={(next: PropertyType) => changeType(key, next)}
                    />
                  ) : (
                    <Icon
                      class="frontmatter-type-icon"
                      icon={TYPE_ICONS[type]}
                    />
                  )}
                  {renderKey(key, keyId, editable)}
                  {error ? (
                    <span id={errorId} class="frontmatter-message" role="alert">
                      {error.reason === 'flow'
                        ? texts.flowDatetime
                        : error.reason === 'comment'
                          ? texts.moveComment
                          : texts.writeFailed}
                    </span>
                  ) : null}
                </div>
                <div class="frontmatter-value">
                  <div
                    class={clsx(
                      'frontmatter-field',
                      type === 'checkbox' && 'checkbox'
                    )}
                  >
                    <Field
                      key={type}
                      property={property}
                      id={id}
                      keyId={keyId}
                      texts={texts}
                      editable={editable}
                      changed={property !== current}
                      onCommit={props.onCommit}
                      onHold={(value: Property | null) => {
                        if (value) held.set(current.key, value)
                        else held.delete(current.key)
                      }}
                    />
                  </div>
                  {editable ? (
                    <button
                      type="button"
                      class="frontmatter-remove"
                      aria-label={fill(texts.removeProperty, { key })}
                      aria-describedby={
                        error?.part === 'remove' ? errorId : undefined
                      }
                      title={fill(texts.removeProperty, { key })}
                      onClick={() => remove(key, index)}
                    >
                      <Icon icon={removeIcon} />
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
          {adding.value ? renderNew(adding.value.type, editable) : null}
          {editable && !adding.value ? (
            <button type="button" class="frontmatter-add" onClick={startAdd}>
              <Icon icon={plusIcon} />
              <span class="frontmatter-add-label">{texts.addProperty}</span>
            </button>
          ) : null}
          {editable ? (
            <span id={hintId} hidden>
              {texts.moveHint}
            </span>
          ) : null}
          {indicator.value != null ? (
            <div
              class="frontmatter-drop-indicator"
              aria-hidden="true"
              style={{ top: `${indicator.value}px` }}
            />
          ) : null}
          {ghost.value != null && ghostOf ? (
            <div
              class="frontmatter-drag-ghost"
              aria-hidden="true"
              style={{ top: `${ghost.value}px` }}
            >
              <Icon icon={TYPE_ICONS[ghostOf.type]} />
              <span>{ghostOf.key}</span>
            </div>
          ) : null}
          <span class="frontmatter-announce" role="status">
            {announcement.value}
          </span>
        </div>
      )
    }
  },
})
