import type { EditorView } from '@milkdown/kit/prose/view'

import { Icon } from '@milkdown/kit/component'
import { defineComponent, type ShallowRef, type VNodeRef, h } from 'vue'

import { keepAlive } from '../../utils/keep-alive'

keepAlive(h)

type InlineEditTooltipProps = {
  confirmIcon: string
  confirmLabel?: string
  invalidText?: string
  innerView: ShallowRef<EditorView | null>
  updateValue: ShallowRef<() => void>
  invalid: ShallowRef<boolean>
}

export const InlineEditTooltipComponent =
  defineComponent<InlineEditTooltipProps>({
    props: {
      confirmIcon: {
        type: String,
        required: true,
      },
      confirmLabel: {
        type: String,
        required: false,
      },
      invalidText: {
        type: String,
        required: false,
      },
      innerView: {
        type: Object,
        required: true,
      },
      updateValue: {
        type: Object,
        required: true,
      },
      invalid: {
        type: Object,
        required: true,
      },
    },
    setup(props) {
      const innerViewRef: VNodeRef = (el) => {
        if (!el || !(el instanceof HTMLElement)) return
        // Moving the editor that is there already would take its focus.
        const dom = props.innerView.value?.dom
        if (dom && el.childNodes.length === 1 && el.firstChild === dom) return
        while (el.firstChild) {
          el.removeChild(el.firstChild)
        }
        if (props.innerView.value) {
          el.appendChild(props.innerView.value.dom)
        }
      }
      const onUpdate = (e: Event) => {
        e.preventDefault()
        props.updateValue.value()
      }

      return () => {
        const innerView = props.innerView.value && <div ref={innerViewRef} />
        const confirm = (
          <button
            type="button"
            aria-label={props.confirmLabel}
            title={props.confirmLabel}
            onPointerdown={onUpdate}
          >
            <Icon icon={props.confirmIcon} />
          </button>
        )
        if (props.invalidText == null) {
          return (
            <div class="container">
              {innerView}
              {confirm}
            </div>
          )
        }
        // The message is there only when the value is checked. It is
        // empty while the value is valid, and a screen reader reads it
        // when it is filled.
        return (
          <div class="container">
            {innerView}
            {confirm}
            <div class="invalid-message" role="alert">
              {props.invalid.value ? props.invalidText : ''}
            </div>
          </div>
        )
      }
    },
  })
