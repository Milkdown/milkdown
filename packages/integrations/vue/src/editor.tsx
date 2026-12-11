import type { Editor } from '@milkdown/core'
import type { Ref } from 'vue'

import { Fragment, defineComponent, h, provide, ref } from 'vue'

import type { GetEditor } from './types'

import { editorInfoCtxKey } from './consts'
import { MdxPortalStore, MdxPortals } from './mdx'
import { useGetEditor } from './use-get-editor'

function keepAlive(..._args: unknown[]) {}
keepAlive(h, Fragment)

export const Milkdown = defineComponent({
  name: 'Milkdown',
  setup: () => {
    const domRef = useGetEditor()

    return () => <div data-milkdown-root ref={domRef} />
  },
})

export const MilkdownProvider = defineComponent({
  name: 'MilkdownProvider',
  setup: (_, { slots }) => {
    const dom = ref<HTMLDivElement | null>(null)
    const editorFactory = ref<GetEditor | undefined>(undefined)
    const editor = ref<Editor | undefined>(undefined) as Ref<Editor | undefined>
    const loading = ref(true)
    const mdxPortals = new MdxPortalStore()

    provide(editorInfoCtxKey, {
      loading,
      dom,
      editor,
      editorFactory,
      mdxPortals,
    })

    return () => (
      <>
        {slots.default?.()}
        <MdxPortals store={mdxPortals} />
      </>
    )
  },
})
