import type { Editor } from '@milkdown/core'
import type { Dispatch, RefObject, SetStateAction } from 'react'

import type { MdxPortalStore } from './mdx'

/// Anything that creates and destroys an editor.
/// An `Editor` fits, and so do `Crepe` and `CrepeBuilder` from `@milkdown/crepe`.
export interface EditorLike {
  create: () => Promise<Editor>
  destroy: () => Promise<Editor>
}

export type GetEditor = (container: HTMLElement) => EditorLike | undefined
export interface UseEditorReturn {
  readonly loading: boolean
  readonly get: () => Editor | undefined
}

export interface EditorInfoCtx {
  loading: boolean
  setLoading: Dispatch<SetStateAction<boolean>>
  dom: RefObject<HTMLDivElement | undefined>
  editor: RefObject<Editor | undefined>
  editorFactory: GetEditor | undefined
  setEditorFactory: Dispatch<SetStateAction<GetEditor | undefined>>
  mdxPortals: MdxPortalStore
}
