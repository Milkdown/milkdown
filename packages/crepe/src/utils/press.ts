/// Event handlers for a button that runs its action on `pointerdown`.
///
/// The `pointerdown` handler prevents the default, so a press with a
/// pointer leaves the focus and the selection in the editor. A keyboard
/// activation (Enter or Space on a focused button) fires no
/// `pointerdown`, only a `click` with `detail` 0, so the action runs on
/// that `click` too. A `click` from a pointer has a `detail` of 1 or more,
/// and its action already ran on `pointerdown`.
export function pressHandlers(run: (e: Event) => void) {
  return {
    onPointerdown: (e: PointerEvent) => {
      e.preventDefault()
      run(e)
    },
    onClick: (e: MouseEvent) => {
      if (e.detail !== 0) return
      e.preventDefault()
      run(e)
    },
  }
}
