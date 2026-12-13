import type { Editor } from '@milkdown/core'
import type { FC, ReactNode } from 'react'

import React, { useMemo, useRef, useState } from 'react'

import type { EditorInfoCtx, GetEditor } from './types'

import { MdxPortalStore, MdxPortals } from './mdx'
import { editorInfoContext, useGetEditor } from './use-get-editor'

export const Milkdown: FC = () => {
  const domRef = useGetEditor()

  return <div data-milkdown-root ref={domRef} />
}

export const MilkdownProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const dom = useRef<HTMLDivElement | undefined>(undefined)
  const [editorFactory, setEditorFactory] = useState<GetEditor | undefined>(
    undefined
  )
  const editor = useRef<Editor | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [mdxPortals] = useState(() => new MdxPortalStore())

  const editorInfoCtx = useMemo<EditorInfoCtx>(
    () => ({
      loading,
      dom,
      editor,
      setLoading,
      editorFactory,
      setEditorFactory,
      mdxPortals,
    }),
    [loading, editorFactory, mdxPortals]
  )

  return (
    <editorInfoContext.Provider value={editorInfoCtx}>
      {children}
      <MdxPortals store={mdxPortals} />
    </editorInfoContext.Provider>
  )
}
