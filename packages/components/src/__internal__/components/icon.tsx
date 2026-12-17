import clsx from 'clsx'
import DOMPurify from 'dompurify'
import { h } from 'vue'

import { keepAlive } from '../keep-alive'

keepAlive(h)

type IconProps = {
  icon?: string | null
  class?: string
  /// The event is a `pointerdown`, or a `click` that no pointer made.
  /// It is declared as a method, so a handler that takes a
  /// `PointerEvent` still fits.
  onClick?(this: void, event: MouseEvent): void
}

/// `onClick` runs on `pointerdown`, which keeps the selection of the
/// editor. A screen reader or a keyboard activates an element with a
/// `click` that no pointer made. That click has `detail` 0, and runs
/// `onClick` too. A click of a pointer has run it already.
export function Icon({ icon, class: className, onClick }: IconProps) {
  return (
    <span
      class={clsx('milkdown-icon', className)}
      onPointerdown={onClick}
      onClick={(event: MouseEvent) => {
        if (event.detail === 0) onClick?.(event)
      }}
      innerHTML={icon ? DOMPurify.sanitize(icon.trim()) : undefined}
    />
  )
}

Icon.props = {
  icon: {
    type: String,
    required: false,
  },
  class: {
    type: String,
    required: false,
  },
  onClick: {
    type: Function,
    required: false,
  },
}
