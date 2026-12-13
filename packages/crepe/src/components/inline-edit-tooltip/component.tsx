import type { EditorView } from '@milkdown/kit/prose/view'

import { Icon } from '@milkdown/kit/component'
import { defineComponent, type ShallowRef, type VNodeRef, h } from 'vue'

import { keepAlive } from '../../utils/keep-alive'

keepAlive(h)

type InlineEditTooltipProps = {
  confirmIcon: string
  innerView: ShallowRef<EditorView | null>
  updateValue: ShallowRef<() => void>
}

export const InlineEditTooltipComponent =
  defineComponent<InlineEditTooltipProps>({
    props: {
      confirmIcon: {
        type: String,
        required: true,
      },
      innerView: {
        type: Object,
        required: true,
      },
      updateValue: {
        type: Object,
        required: true,
      },
    },
    setup(props) {
      const innerViewRef: VNodeRef = (el) => {
        if (!el || !(el instanceof HTMLElement)) return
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
        return (
          <div class="container">
            {props.innerView.value && <div ref={innerViewRef} />}
            <button type="button" onPointerdown={onUpdate}>
              <Icon icon={props.confirmIcon} />
            </button>
          </div>
        )
      }
    },
  })
