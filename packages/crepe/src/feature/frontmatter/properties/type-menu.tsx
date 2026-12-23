import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
} from '@floating-ui/dom'
import { Icon } from '@milkdown/kit/component'
import clsx from 'clsx'
import {
  defineComponent,
  h,
  onBeforeUnmount,
  ref,
  watch,
  type PropType,
} from 'vue'

import type { PropertyType } from './model'

import {
  bulletListIcon,
  calendarIcon,
  checkBoxCheckedIcon,
  numberIcon,
  scheduleIcon,
  textIcon,
} from '../../../icons'
import { keepAlive } from '../../../utils/keep-alive'
import { pressHandlers } from '../../../utils/press'

keepAlive(h)

/// The types of a property, in the order of the menu.
export const PROPERTY_TYPES: readonly PropertyType[] = [
  'text',
  'number',
  'checkbox',
  'date',
  'datetime',
  'list',
]

/// The icon of each type.
export const TYPE_ICONS: Record<PropertyType, string> = {
  text: textIcon,
  number: numberIcon,
  checkbox: checkBoxCheckedIcon,
  date: calendarIcon,
  datetime: scheduleIcon,
  list: bulletListIcon,
}

// The space between the button and the menu, and between the menu and
// the edge of the page.
const GAP = 4
const EDGE = 8

/// A button with the icon of a type, and the menu of the types that it
/// opens. The menu is a `menu` of `menuitemradio` items, with the item
/// of the current type checked.
///
/// - The arrow keys, `Home` and `End` move between the items. `Enter` and
///   `Space` choose one.
/// - `Escape` and `Tab` close the menu, and give the focus back to the
///   button. A press out of the menu closes it. `Escape` before the menu
///   has its place closes it too, and the focus stays where it is.
/// - `Escape` on the button of a closed menu calls `onEscape`.
/// - A press with the pointer does not take the focus from where it is,
///   such as the field of a name.
///
/// The menu is hidden until it has its place, so that the focus on an
/// item does not scroll the page to where the menu was first drawn.
export const TypeMenu = defineComponent({
  props: {
    type: { type: String as PropType<PropertyType>, required: true },
    /// The id of the menu.
    id: { type: String, required: true },
    /// The name of the button.
    label: { type: String, required: true },
    /// The id of an element that describes the button, such as an error.
    describedby: { type: String, default: undefined },
    names: {
      type: Object as PropType<Record<PropertyType, string>>,
      required: true,
    },
    /// Called with the type that the user chose. The menu is closed
    /// then. The owner gives the focus to where it must go.
    onSelect: {
      type: Function as PropType<(type: PropertyType) => void>,
      required: true,
    },
    /// Called on `Escape` on the button when the menu is closed, such as
    /// to drop a new property. The button handles it itself: a parent
    /// that listens to it can miss a key that comes in the millisecond in
    /// which the parent is drawn, as Vue drops it there.
    onEscape: {
      type: Function as PropType<() => void>,
      default: undefined,
    },
  },
  setup(props) {
    const open = ref(false)
    // The item that takes the focus when the menu has its place.
    let pending: 'checked' | 'last' | null = null
    const button = ref<HTMLButtonElement>()
    const menu = ref<HTMLElement>()

    const items = () => [
      ...(menu.value?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ??
        []),
    ]

    const close = (focus: boolean) => {
      open.value = false
      pending = null
      if (focus) button.value?.focus()
    }

    const focusItem = (at: 'checked' | 'last') => {
      const list = items()
      const index =
        at === 'last' ? list.length - 1 : PROPERTY_TYPES.indexOf(props.type)
      list[Math.max(0, index)]?.focus({ preventScroll: true })
    }

    const show = (at: 'checked' | 'last') => {
      pending = at
      open.value = true
    }

    // The menu is below the button, or above it where there is no room.
    watch(
      menu,
      (element, _, onCleanup) => {
        const anchor = button.value
        if (!element || !anchor) return
        // The menu shows when it has its place.
        element.style.visibility = 'hidden'
        const place = () => {
          void computePosition(anchor, element, {
            placement: 'bottom-start',
            middleware: [
              offset(GAP),
              flip({ padding: EDGE }),
              shift({ padding: EDGE }),
            ],
          }).then(({ x, y }) => {
            // A menu that closed before its place came does nothing.
            if (!open.value || menu.value !== element) return
            element.style.left = `${x}px`
            element.style.top = `${y}px`
            element.style.visibility = ''
            const at = pending
            pending = null
            if (at) focusItem(at)
          })
        }
        onCleanup(autoUpdate(anchor, element, place))
      },
      { flush: 'post' }
    )

    // A press out of the menu and its button closes the menu.
    const onPress = (event: Event) => {
      const path = event.composedPath()
      if (menu.value && path.includes(menu.value)) return
      if (button.value && path.includes(button.value)) return
      close(false)
    }
    // Escape before the menu has its place, and the focus, closes it. The
    // focus is still where it was, and stays there.
    const onEarlyKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pending === null) return
      event.preventDefault()
      event.stopPropagation()
      close(false)
    }
    watch(open, (value, _, onCleanup) => {
      const doc = button.value?.ownerDocument
      if (!value || !doc) return
      doc.addEventListener('pointerdown', onPress, true)
      doc.addEventListener('keydown', onEarlyKey, true)
      onCleanup(() => {
        doc.removeEventListener('pointerdown', onPress, true)
        doc.removeEventListener('keydown', onEarlyKey, true)
      })
    })
    onBeforeUnmount(() => {
      open.value = false
    })

    const onButtonKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (open.value || !props.onEscape) return
        event.preventDefault()
        event.stopPropagation()
        props.onEscape()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      event.stopPropagation()
      show(event.key === 'ArrowUp' ? 'last' : 'checked')
    }

    const onMenuKey = (event: KeyboardEvent) => {
      const list = items()
      const index = list.indexOf(event.target as HTMLElement)
      let next: number
      switch (event.key) {
        case 'ArrowDown':
          next = (index + 1) % list.length
          break
        case 'ArrowUp':
          next = (index - 1 + list.length) % list.length
          break
        case 'Home':
          next = 0
          break
        case 'End':
          next = list.length - 1
          break
        case 'Escape':
          event.preventDefault()
          event.stopPropagation()
          close(true)
          return
        case 'Tab':
          // The focus goes to the button first, so that the browser
          // moves it on from there.
          event.stopPropagation()
          close(true)
          return
        default:
          return
      }
      event.preventDefault()
      event.stopPropagation()
      list[next]?.focus()
    }

    const choose = (type: PropertyType) => {
      close(false)
      props.onSelect(type)
    }

    return () => {
      const { names } = props
      const buttonId = `${props.id}-button`
      return (
        <span class="frontmatter-type-menu">
          <button
            ref={button}
            id={buttonId}
            type="button"
            class={clsx('frontmatter-type', open.value && 'active')}
            aria-label={props.label}
            aria-describedby={props.describedby}
            title={props.label}
            aria-haspopup="menu"
            aria-expanded={open.value ? 'true' : 'false'}
            aria-controls={open.value ? props.id : undefined}
            onKeydown={onButtonKey}
            {...pressHandlers(() => {
              if (open.value) close(true)
              else show('checked')
            })}
          >
            <Icon icon={TYPE_ICONS[props.type]} />
          </button>
          {open.value ? (
            <div
              ref={menu}
              id={props.id}
              class="frontmatter-type-list"
              role="menu"
              aria-labelledby={buttonId}
              onKeydown={onMenuKey}
            >
              {PROPERTY_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  role="menuitemradio"
                  class="frontmatter-type-option"
                  tabindex={-1}
                  aria-checked={type === props.type ? 'true' : 'false'}
                  data-type={type}
                  onClick={() => choose(type)}
                >
                  <Icon icon={TYPE_ICONS[type]} />
                  <span>{names[type]}</span>
                </button>
              ))}
            </div>
          ) : null}
        </span>
      )
    }
  },
})
