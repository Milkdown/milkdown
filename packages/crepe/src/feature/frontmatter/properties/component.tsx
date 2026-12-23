import { Icon } from '@milkdown/kit/component'
import { browser } from '@milkdown/kit/prose'
import clsx from 'clsx'
import {
  computed,
  defineComponent,
  h,
  inject,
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

import type { ListItem, Property, PropertyEdit, PropertyType } from './model'

import {
  bulletListIcon,
  calendarIcon,
  checkBoxCheckedIcon,
  clearIcon,
  numberIcon,
  scheduleIcon,
  textIcon,
} from '../../../icons'
import { keepAlive } from '../../../utils/keep-alive'

keepAlive(h)

/// The texts of the table of properties.
export interface PropertiesTexts {
  /// The name of the table.
  label: string
  /// The text of a table with no property.
  empty: string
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
  /// The property changed after the field was drawn. The field shows the
  /// new value.
  | 'stale'
  /// It could not be written. The view shows the source.
  | 'failed'

type Commit = (edit: PropertyEdit) => CommitResult

/// The fields that have text that is not written. `flush` writes it.
/// The view calls it before the table goes, so that no text is lost.
export interface Drafts {
  flush: () => void
}

// What the table gives to its fields.
interface TableContext {
  /// Add a function that writes the text of a field that is not written.
  /// It gives the function that removes it.
  addDraft: (save: () => void) => () => void
}

const TABLE: InjectionKey<TableContext> = Symbol('frontmatter-table')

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

const ICONS: Record<PropertyType, string> = {
  text: textIcon,
  number: numberIcon,
  checkbox: checkBoxCheckedIcon,
  date: calendarIcon,
  datetime: scheduleIcon,
  list: bulletListIcon,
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
    const invalid = ref(false)
    // A browser gives an empty value for input that does not fit, such
    // as `1e` in a number field. Only the element tells them apart.
    const element = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
    watch(dirty, (value) => props.onHold(value ? props.property : null))
    onBeforeUnmount(() => props.onHold(null))

    const save = () => {
      // A read-only editor keeps the text. It is written when the editor
      // is editable again.
      if (!props.editable) return
      if (element.value?.validity?.badInput) {
        invalid.value = true
        return
      }
      if (!dirty.value) {
        invalid.value = false
        return
      }
      const { key, type } = property()
      const kind = type as 'text' | 'number' | 'date' | 'datetime'
      const result = props.onCommit({ kind, key, text: draft.value })
      invalid.value = result === 'invalid'
      if (result !== 'invalid') sync()
    }
    useFlush(() => save())

    return () => {
      const p = property()
      const message = invalid.value
        ? p.type === 'number'
          ? props.texts.invalidNumber
          : props.texts.invalidDate
        : props.changed
          ? props.texts.changed
          : ''
      const messageId = `${props.id}-message`
      const common = {
        id: props.id,
        ref: element,
        class: 'frontmatter-input',
        'data-primary': '',
        'data-dirty': dirty.value ? 'true' : undefined,
        disabled: !props.editable,
        value: draft.value,
        autocomplete: 'off',
        'aria-invalid': invalid.value ? ('true' as const) : undefined,
        'aria-describedby': message ? messageId : undefined,
        onBlur: save,
      }
      const onInput = (event: Event) => {
        draft.value = (event.target as HTMLInputElement).value
        invalid.value = false
      }
      let control
      if (p.type === 'text') {
        control = (
          <textarea
            {...common}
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
                invalid.value = false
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
            class={clsx('frontmatter-message', !invalid.value && 'changed')}
            role={invalid.value ? 'alert' : 'status'}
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
        onBlur={save}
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
              onBlur={add}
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

/// The table of the properties of a frontmatter. Each property is a row
/// with an icon of its type, its key, and a field for its value.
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
    provide(TABLE, {
      addDraft: (save) => {
        saves.add(save)
        return () => saves.delete(save)
      },
    })
    props.drafts.flush = () => {
      for (const save of saves) save()
    }

    // The properties that a field keeps while it has text that is not
    // written, by key. A change of the type elsewhere does not remove the
    // field, so the focus and the text stay.
    const held = shallowReactive(new Map<string, Property>())

    // A field that is drawn again, for a new type, takes the focus of the
    // field that it replaces.
    const root = ref<HTMLElement>()
    let focused: string | null = null
    const activeElement = () =>
      (root.value?.getRootNode() as Document | ShadowRoot | undefined)
        ?.activeElement ?? null
    onBeforeUpdate(() => {
      const active = activeElement()
      focused =
        active?.closest<HTMLElement>('.frontmatter-property')?.dataset.key ??
        null
    })
    onUpdated(() => {
      if (focused == null || !root.value) return
      const active = activeElement()
      if (active && root.value.contains(active)) return
      const row = [
        ...root.value.querySelectorAll<HTMLElement>('.frontmatter-property'),
      ].find((row) => row.dataset.key === focused)
      row?.querySelector<HTMLElement>('[data-primary]:not([disabled])')?.focus()
      focused = null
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

    return () => {
      const { properties, editable } = props.state.value
      const { texts } = props
      return (
        <div
          ref={root}
          class="frontmatter-properties-table"
          role="group"
          aria-label={texts.label}
          onKeydown={onKeydown}
        >
          {properties.length === 0 ? (
            <p class="frontmatter-empty">{texts.empty}</p>
          ) : (
            properties.map((current, index) => {
              const id = `${prefix}-${index}`
              const keyId = `${id}-key`
              const hold = held.get(current.key)
              const property =
                hold && hold.type !== current.type ? hold : current
              const Field = FIELDS[property.type]
              return (
                <div
                  key={property.key}
                  class="frontmatter-property"
                  data-key={property.key}
                  data-type={property.type}
                >
                  <div class="frontmatter-key">
                    <Icon
                      class="frontmatter-type-icon"
                      icon={ICONS[property.type]}
                    />
                    <label
                      id={keyId}
                      for={
                        property.type === 'list' && !editable ? undefined : id
                      }
                      title={property.key}
                    >
                      {property.key}
                    </label>
                  </div>
                  <div
                    class={clsx(
                      'frontmatter-value',
                      property.type === 'checkbox' && 'checkbox'
                    )}
                  >
                    <Field
                      key={property.type}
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
                </div>
              )
            })
          )}
        </div>
      )
    }
  },
})
