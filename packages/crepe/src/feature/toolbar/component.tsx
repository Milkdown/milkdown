import type { Ctx } from '@milkdown/kit/ctx'
import type { Selection } from '@milkdown/kit/prose/state'

import { Icon } from '@milkdown/kit/component'
import { editorCtx, EditorStatus, editorViewCtx } from '@milkdown/kit/core'
import clsx from 'clsx'
import {
  defineComponent,
  type Ref,
  type ShallowRef,
  h,
  Fragment,
  computed,
} from 'vue'

import type { ToolbarFeatureConfig } from '.'

import { keepAlive } from '../../utils/keep-alive'
import { pressHandlers } from '../../utils/press'
import { getGroups, type ToolbarItem } from './config'

keepAlive(h, Fragment)

type ToolbarProps = {
  ctx: Ctx
  hide: () => void
  show: Ref<boolean>
  selection: ShallowRef<Selection>
  config?: ToolbarFeatureConfig
}

export const Toolbar = defineComponent<ToolbarProps>({
  props: {
    ctx: {
      type: Object,
      required: true,
    },
    hide: {
      type: Function,
      required: true,
    },
    show: {
      type: Object,
      required: true,
    },
    selection: {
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

    // The toolbar can stay open, with a button focused, after the editor
    // turns readonly. A press must not edit then.
    const press = (fn?: (ctx: Ctx) => void) =>
      pressHandlers(() => {
        if (!ctx || !ctx.get(editorViewCtx).editable) return
        fn?.(ctx)
      })

    function checkActive(checker: ToolbarItem['active']) {
      // make sure the function subscribed to vue reactive
      keepAlive(props.selection.value)
      // Check if the edtior is ready
      const status = ctx.get(editorCtx).status
      if (status !== EditorStatus.Created) return false

      return checker(ctx)
    }

    const groupInfo = computed(() => getGroups(config, ctx))

    /// The `title` shown on hover: the item's name, with its shortcut appended
    /// when one was configured.
    function tooltipFor(item: ToolbarItem) {
      if (!item.label) return undefined
      return item.shortcut ? `${item.label} (${item.shortcut})` : item.label
    }

    return () => {
      return (
        <>
          {groupInfo.value
            .map((group) => {
              return group.items.map((item) => {
                return (
                  <button
                    type="button"
                    class={clsx(
                      'toolbar-item',
                      ctx && checkActive(item.active) && 'active'
                    )}
                    data-toolbar-item={item.key}
                    title={tooltipFor(item)}
                    aria-label={item.label}
                    aria-keyshortcuts={item.ariaKeyshortcuts}
                    {...press(item.onRun)}
                  >
                    <Icon icon={item.icon} />
                  </button>
                )
              })
            })
            .reduce((acc, curr, index) => {
              if (index === 0) {
                acc.push(...curr)
              } else {
                acc.push(<div class="divider"></div>, ...curr)
              }
              return acc
            }, [])}
        </>
      )
    }
  },
})
