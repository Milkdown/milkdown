import { Icon } from '@milkdown/kit/component'
import { defineComponent, ref, h, Fragment } from 'vue'

import { keepAlive } from '../../../utils/keep-alive'

keepAlive(h, Fragment)

interface BlockHandleProps {
  onAdd: () => void
  addIcon: string
  addLabel: string
  handleIcon: string
}

export const BlockHandle = defineComponent<BlockHandleProps>({
  props: {
    onAdd: {
      type: Function,
      required: true,
    },
    addIcon: {
      type: String,
      required: true,
    },
    addLabel: {
      type: String,
      required: true,
    },
    handleIcon: {
      type: String,
      required: true,
    },
  },
  setup(props) {
    const addButton = ref<HTMLDivElement>()

    return () => {
      return (
        <>
          <div
            ref={addButton}
            class="operation-item add"
            role="button"
            title={props.addLabel}
            aria-label={props.addLabel}
            onPointerdown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              addButton.value?.classList.add('active')
            }}
            onPointerup={(e) => {
              e.preventDefault()
              e.stopPropagation()
              addButton.value?.classList.remove('active')
              props.onAdd()
            }}
            // A screen reader activates the button with a click that no
            // pointer made. That click has `detail` 0. A click of a
            // pointer comes after `pointerup`, which has added the block.
            onClick={(e) => {
              if (e.detail !== 0) return
              e.preventDefault()
              e.stopPropagation()
              props.onAdd()
            }}
          >
            <Icon icon={props.addIcon} />
          </div>
          <div class="operation-item">
            <Icon icon={props.handleIcon} />
          </div>
        </>
      )
    }
  },
})
