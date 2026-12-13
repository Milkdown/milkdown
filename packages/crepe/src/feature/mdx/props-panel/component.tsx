import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
  size,
} from '@floating-ui/dom'
import { Icon } from '@milkdown/kit/component'
import clsx from 'clsx'
import {
  defineComponent,
  h,
  nextTick,
  ref,
  watch,
  type PropType,
  type ShallowRef,
} from 'vue'

import type { FieldCommit, FieldInput, PropField } from './fields'
import type { PanelState } from './view'

import { keepAlive } from '../../../utils/keep-alive'

keepAlive(h)

/// The icon and the texts of the panel for the props of an element.
export interface MdxPropsPanelConfig {
  /// The icon of the button that opens the form.
  editIcon: string
  /// The name of the button that opens the form. A screen reader reads
  /// it, and it is the title of the button.
  editLabel: string
  /// The message of a field whose expression is not valid.
  invalidText: string
  /// The message of a field whose value does not fit where the element
  /// is in the document: a value with lines for an element in a heading,
  /// for example.
  placeText: string
  /// The message of a required field that is empty.
  requiredText: string
  /// The message of a field whose value does not fit the type of the
  /// prop. The value is kept as it is written.
  mismatchText: string
}

/// A commit of a field. `base` is the value in the document that the
/// field shows, as `PropField.current` has it.
type Commit = (name: string, base: string, input: FieldInput) => FieldCommit

/// A commit for the element that the form was drawn for. The number
/// tells which element that is.
type CommitFor = (
  serial: number,
  name: string,
  base: string,
  input: FieldInput
) => FieldCommit

const FieldView = defineComponent({
  props: {
    field: { type: Object as PropType<PropField>, required: true },
    id: { type: String, required: true },
    config: { type: Object as PropType<MdxPropsPanelConfig>, required: true },
    onCommit: { type: Function as PropType<Commit>, required: true },
    onClose: { type: Function as PropType<() => void>, required: true },
  },
  setup(props) {
    const draft = ref(props.field.text)
    const invalid = ref<'required' | 'expression' | 'place' | null>(null)

    // A change from elsewhere replaces what was typed in this field. A
    // change of another field does not.
    watch(
      () => props.field.current,
      () => {
        draft.value = props.field.text
        invalid.value = null
      }
    )

    const commit = (input: FieldInput) => {
      const { name, current } = props.field
      const result = props.onCommit(name, current, input)
      invalid.value = result.kind === 'invalid' ? result.reason : null
    }

    const commitText = (event: Event) => {
      const input = event.target as HTMLInputElement
      const badInput = input.validity?.badInput ?? false
      // A field that was not changed writes nothing.
      if (draft.value === props.field.text && !badInput && !invalid.value)
        return
      commit({ text: draft.value, badInput })
    }

    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        // What was typed and not written is dropped, with the message
        // about it. The blur that comes next then writes nothing.
        draft.value = props.field.text
        invalid.value = null
        props.onClose()
        return
      }
      // Enter with Shift makes a line in a string or in the source of an
      // expression.
      if (event.key === 'Enter' && !event.isComposing && !event.shiftKey) {
        event.preventDefault()
        commitText(event)
      }
    }

    return () => {
      const { field, id, config } = props
      const messageId = `${id}-message`
      const message =
        invalid.value === 'required'
          ? config.requiredText
          : invalid.value === 'expression'
            ? config.invalidText
            : invalid.value === 'place'
              ? config.placeText
              : field.mismatch
                ? config.mismatchText
                : ''
      const described = message ? messageId : undefined

      let control
      if (field.control === 'checkbox') {
        control = (
          <input
            id={id}
            type="checkbox"
            class="mdx-prop-checkbox"
            checked={field.checked}
            onChange={(event: Event) =>
              commit({ checked: (event.target as HTMLInputElement).checked })
            }
          />
        )
      } else if (field.control === 'select') {
        const options = field.spec.options ?? []
        const absent = field.current === ''
        control = (
          <select
            id={id}
            class={clsx('mdx-prop-input', draft.value === '' && 'placeholder')}
            value={draft.value}
            aria-required={field.spec.required ? 'true' : undefined}
            onChange={(event: Event) => {
              draft.value = (event.target as HTMLSelectElement).value
              commit({ text: draft.value })
            }}
          >
            {!field.spec.required || absent ? (
              <option value="" disabled={!!field.spec.required}>
                {field.placeholder}
              </option>
            ) : null}
            {options.map((option) => (
              <option value={option}>{option}</option>
            ))}
          </select>
        )
      } else if (field.control !== 'number') {
        // A text input drops the line breaks of its value. A string and
        // the source of an expression may have them.
        const raw = field.control === 'raw'
        control = (
          <textarea
            id={id}
            class={clsx('mdx-prop-input', raw && 'expression')}
            value={draft.value}
            rows={draft.value.split('\n').length}
            placeholder={field.placeholder}
            spellcheck={raw ? false : undefined}
            autocomplete="off"
            aria-required={field.spec.required ? 'true' : undefined}
            aria-invalid={invalid.value ? 'true' : undefined}
            aria-describedby={described}
            onInput={(event: Event) => {
              draft.value = (event.target as HTMLTextAreaElement).value
            }}
            onBlur={commitText}
            onKeydown={onKeydown}
          />
        )
      } else {
        control = (
          <input
            id={id}
            type="number"
            class="mdx-prop-input"
            value={draft.value}
            placeholder={field.placeholder}
            autocomplete="off"
            aria-required={field.spec.required ? 'true' : undefined}
            aria-invalid={invalid.value ? 'true' : undefined}
            aria-describedby={described}
            onInput={(event: Event) => {
              draft.value = (event.target as HTMLInputElement).value
            }}
            onBlur={commitText}
            onKeydown={onKeydown}
          />
        )
      }

      return (
        <div
          class={clsx(
            'mdx-prop-field',
            field.control === 'checkbox' && 'checkbox',
            field.mismatch && 'mismatch',
            invalid.value && 'invalid'
          )}
          data-name={field.name}
        >
          <label for={id}>{field.label}</label>
          {control}
          {message ? (
            <span
              id={messageId}
              class="mdx-prop-message"
              role={invalid.value ? 'alert' : undefined}
            >
              {message}
            </span>
          ) : null}
        </div>
      )
    }
  },
})

// The space between the bar and the form, and between the form and the
// edge of what it has to stay in.
const FORM_GAP = 4
const FORM_EDGE = 8

export const PropsPanel = defineComponent({
  props: {
    config: { type: Object as PropType<MdxPropsPanelConfig>, required: true },
    state: {
      type: Object as PropType<ShallowRef<PanelState | null>>,
      required: true,
    },
    hasFocus: { type: Function as PropType<() => boolean>, required: true },
    onToggle: { type: Function as PropType<() => void>, required: true },
    onCommit: { type: Function as PropType<CommitFor>, required: true },
    onClose: { type: Function as PropType<() => void>, required: true },
  },
  setup(props) {
    // Ids for the labels, apart from any other panel on the page.
    const prefix = `milkdown-mdx-props-${Math.random().toString(36).slice(2, 9)}`
    const barRef = ref<HTMLElement | null>(null)
    const formRef = ref<HTMLElement | null>(null)

    // The form is placed below the bar, with its end at the end of the
    // bar. Where there is no room, it goes above the bar or moves along
    // it, and a form that is larger than the room gets a scrollbar.
    watch(
      formRef,
      (form, _, onCleanup) => {
        const bar = barRef.value
        if (!form || !bar) return
        const place = () => {
          void computePosition(bar, form, {
            placement: 'bottom-end',
            middleware: [
              offset(FORM_GAP),
              flip({ padding: FORM_EDGE }),
              shift({ padding: FORM_EDGE }),
              size({
                padding: FORM_EDGE,
                apply({ availableWidth, availableHeight }) {
                  form.style.maxWidth = `${Math.max(0, availableWidth)}px`
                  form.style.maxHeight = `${Math.max(0, availableHeight)}px`
                },
              }),
            ],
          }).then(({ x, y }) => {
            form.style.left = `${x}px`
            form.style.top = `${y}px`
          })
        }
        onCleanup(autoUpdate(bar, form, place))
      },
      { flush: 'post' }
    )

    // A button that is pressed with the pointer does not take the focus
    // from the editor, so the user can go on typing.
    const onPointerdown = (event: PointerEvent) => {
      if (!props.hasFocus()) event.preventDefault()
    }

    const onToggle = (event: MouseEvent) => {
      // A field that has the focus goes away with the form. The button
      // takes the focus first, so the field writes what was typed in it
      // and the focus stays in the panel.
      const form = formRef.value
      const root = form?.getRootNode() as Document | ShadowRoot | undefined
      if (form?.contains(root?.activeElement ?? null))
        (event.currentTarget as HTMLElement).focus()
      // The button has the focus when it is used with the keyboard. Then
      // the focus goes on to the first field.
      const fromKeyboard = props.hasFocus()
      props.onToggle()
      if (!fromKeyboard || !props.state.value?.open) return
      void nextTick(() => {
        formRef.value
          ?.querySelector<HTMLElement>('input, select, textarea')
          ?.focus()
      })
    }

    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      props.onClose()
    }

    return () => {
      const state = props.state.value
      if (!state) return null
      const { config } = props
      const formId = `${prefix}-form`
      return (
        <div class="mdx-props" onKeydown={onKeydown}>
          <div ref={barRef} class="mdx-props-bar">
            <span class="mdx-props-label">{state.label}</span>
            <button
              type="button"
              class={clsx('mdx-props-edit', state.open && 'active')}
              aria-label={config.editLabel}
              title={config.editLabel}
              aria-expanded={state.open ? 'true' : 'false'}
              aria-controls={state.open ? formId : undefined}
              onPointerdown={onPointerdown}
              onClick={onToggle}
            >
              <Icon icon={config.editIcon} />
            </button>
          </div>
          {state.open ? (
            <form
              id={formId}
              ref={formRef}
              class="mdx-props-form"
              aria-label={state.label}
              onSubmit={(event: Event) => event.preventDefault()}
            >
              {state.fields.map((field, index) => (
                <FieldView
                  key={`${state.serial}:${field.name}`}
                  field={field}
                  id={`${prefix}-${state.serial}-${index}`}
                  config={config}
                  onCommit={(name: string, base: string, input: FieldInput) =>
                    props.onCommit(state.serial, name, base, input)
                  }
                  onClose={props.onClose}
                />
              ))}
            </form>
          ) : null}
        </div>
      )
    }
  },
})
