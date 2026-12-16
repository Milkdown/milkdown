import type { Ctx } from '@milkdown/kit/ctx'

import { Icon } from '@milkdown/kit/component'
import { editorCtx, EditorStatus, editorViewCtx } from '@milkdown/kit/core'
import clsx from 'clsx'
import {
  defineComponent,
  type Ref,
  type VNode,
  h,
  Fragment,
  computed,
  shallowRef,
  onMounted,
  onUnmounted,
  watch,
} from 'vue'

import type { TopBarFeatureConfig } from '.'

import { keepAlive } from '../../utils/keep-alive'
import { pressHandlers } from '../../utils/press'
import { getGroups, type TopBarItem, type TopBarSelector } from './config'

keepAlive(h, Fragment)

type TopBarProps = {
  ctx: Ctx
  version: Ref<number>
  viewReady: Ref<boolean>
  config?: TopBarFeatureConfig
}

export const TopBar = defineComponent<TopBarProps>({
  props: {
    ctx: {
      type: Object,
      required: true,
    },
    version: {
      type: Object,
      required: true,
    },
    viewReady: {
      type: Object,
      required: true,
    },
    config: {
      type: Object,
      required: false,
    },
  },
  setup(props) {
    const { ctx, config } = props
    /// The open selector. Its id holds the group key, as two groups can
    /// have items with the same key, and it keeps the selector's own
    /// disabled check.
    const openSelector = shallowRef<{
      id: string
      checker: TopBarItem['disabled']
    } | null>(null)

    function isReady() {
      const status = ctx.get(editorCtx).status
      if (status === EditorStatus.Created) return true
      // The view is in the ctx before the creation ends, and the items
      // can be checked against it.
      return status === EditorStatus.OnCreate && props.viewReady.value
    }

    function subscribeState() {
      keepAlive(props.version.value)
    }

    function checkActive(checker: TopBarItem['active']) {
      subscribeState()
      if (!isReady()) return false
      return checker(ctx)
    }

    function checkDisabled(checker: TopBarItem['disabled']) {
      subscribeState()
      if (!checker || !isReady()) return false
      return checker(ctx)
    }

    function getSelectorLabel(selector: TopBarSelector): string {
      subscribeState()
      if (!isReady()) return selector.options[0]?.label ?? ''
      return selector.activeLabel(ctx)
    }

    function onToggleSelector(
      id: string,
      checker: TopBarItem['disabled'],
      e: Event
    ) {
      e.stopPropagation()
      openSelector.value =
        openSelector.value?.id === id ? null : { id, checker }
    }

    /// Move the focus back to the button of a selector. A keyboard user
    /// would lose the focus to the page when the dropdown that holds it
    /// closes.
    function focusSelectorButton(e: Event) {
      const target = e.currentTarget as HTMLElement | null
      target
        ?.closest('.top-bar-heading-selector')
        ?.querySelector<HTMLElement>('.top-bar-heading-button')
        ?.focus()
    }

    /// Whether the focus is still on the target of `e`, or fell to the
    /// page. The target is looked up in its own root, which is a shadow
    /// root when the editor is mounted in one: the document only sees the
    /// host there.
    function focusStayed(e: Event) {
      const target = e.currentTarget as HTMLElement | null
      if (!target) return false
      const root = target.getRootNode() as Document | ShadowRoot
      if (root.activeElement === target) return true
      const doc = target.ownerDocument
      return !doc.activeElement || doc.activeElement === doc.body
    }

    function onSelectorKeydown(e: KeyboardEvent) {
      if (e.key !== 'Escape' || openSelector.value === null) return
      e.preventDefault()
      e.stopPropagation()
      focusSelectorButton(e)
      openSelector.value = null
    }

    const clickOutsideHandler = (e: PointerEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('.top-bar-heading-selector')) return
      openSelector.value = null
    }

    onMounted(() => {
      window.addEventListener('pointerdown', clickOutsideHandler)
    })

    onUnmounted(() => {
      window.removeEventListener('pointerdown', clickOutsideHandler)
    })

    const groupInfo = computed(() => getGroups(config, ctx))

    /// Whether an item can run against the state at this moment. A press
    /// can arrive after a readonly or disabled update that the last
    /// render has not seen yet. It takes the check of the pressed item
    /// itself, as two groups can have items with the same key.
    function canRunNow(checker: TopBarItem['disabled']) {
      return isReady() && ctx.get(editorViewCtx).editable && !checker?.(ctx)
    }

    // A selector that becomes disabled while it is open closes. It stays
    // closed when it is enabled again, until it is activated. The watcher
    // runs before the render, which then sees it closed.
    watch(
      () => props.version.value,
      () => {
        const open = openSelector.value
        if (open && isReady() && open.checker?.(ctx)) openSelector.value = null
      }
    )

    function renderSelector(
      id: string,
      itemKey: string,
      selector: TopBarSelector,
      disabled: boolean,
      checker: TopBarItem['disabled']
    ): VNode {
      // A selector that becomes disabled while it is open shows no options.
      const isOpen = !disabled && openSelector.value?.id === id
      const activeLabel = getSelectorLabel(selector)

      return (
        <div
          key={itemKey}
          class="top-bar-heading-selector"
          onKeydown={onSelectorKeydown}
        >
          <button
            type="button"
            class="top-bar-heading-button"
            aria-expanded={isOpen ? 'true' : 'false'}
            disabled={disabled}
            {...pressHandlers((e) => {
              if (disabled) return
              onToggleSelector(id, checker, e)
            })}
          >
            <span class="top-bar-heading-label">{activeLabel}</span>
            {selector.chevronIcon && (
              <span class="top-bar-chevron">
                <Icon icon={selector.chevronIcon} />
              </span>
            )}
          </button>
          {isOpen && (
            <div class="top-bar-heading-dropdown">
              {selector.options.map((option, index) => (
                <button
                  key={`${itemKey}-${index}`}
                  type="button"
                  class={clsx(
                    'top-bar-heading-option',
                    activeLabel === option.label && 'active'
                  )}
                  {...pressHandlers((e) => {
                    e.stopPropagation()
                    openSelector.value = null
                    // The dropdown can outlive a readonly or disabled
                    // update.
                    if (canRunNow(checker)) option.onSelect(ctx)
                    // After the command, so a focus listener of the host
                    // cannot change what the command acts on. Only when the
                    // focus is still on the option, which the closed
                    // dropdown removes: the command can move it elsewhere.
                    if (e.type === 'click' && focusStayed(e)) {
                      focusSelectorButton(e)
                    }
                  })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )
    }

    function renderButton(
      item: TopBarItem & { key: string; onRun: (ctx: Ctx) => void }
    ): VNode {
      const disabled = checkDisabled(item.disabled)
      return (
        <button
          key={item.key}
          type="button"
          class={clsx('top-bar-item', checkActive(item.active) && 'active')}
          data-top-bar-item={item.key}
          title={item.label}
          aria-label={item.label}
          disabled={disabled}
          {...pressHandlers(() => {
            // A disabled button gets no events in most browsers. The
            // check is for the ones that still send `pointerdown`.
            if (disabled) return
            if (!canRunNow(item.disabled)) return
            item.onRun(ctx)
          })}
        >
          <Icon icon={item.icon} />
        </button>
      )
    }

    return () => {
      // Read the version before the readonly check. A render that returns
      // early must still update when the editor becomes editable again.
      subscribeState()
      const view = isReady() ? ctx.get(editorViewCtx) : null
      const isReadonly = view ? !view.editable : false

      if (isReadonly) return null

      return (
        <div class="top-bar-inner">
          {groupInfo.value
            .map((group) => {
              return group.items.map((item) => {
                if (item.selector) {
                  return renderSelector(
                    `${group.key}:${item.key}`,
                    item.key,
                    item.selector,
                    checkDisabled(item.disabled),
                    item.disabled
                  )
                }
                if (!item.onRun) return null
                return renderButton(
                  item as TopBarItem & {
                    key: string
                    onRun: (ctx: Ctx) => void
                  }
                )
              })
            })
            .reduce((acc, curr, index) => {
              if (index === 0) {
                acc.push(...curr)
              } else {
                const groupKey = groupInfo.value[index]?.key ?? index
                acc.push(
                  <div key={`divider-${groupKey}`} class="top-bar-divider" />,
                  ...curr
                )
              }
              return acc
            }, [] as VNode[])}
        </div>
      )
    }
  },
})
