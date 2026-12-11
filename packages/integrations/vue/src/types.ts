import type { Editor } from '@milkdown/core'
import type { Ref } from 'vue'

import type { MdxPortalStore } from './mdx'

/// Anything that creates and destroys an editor.
/// An `Editor` fits, and so do `Crepe` and `CrepeBuilder` from `@milkdown/crepe`.
export interface EditorLike {
  create: () => Promise<Editor>
  destroy: () => Promise<Editor>
}

export type GetEditor = (container: HTMLDivElement) => EditorLike

export interface EditorInfoCtx {
  dom: Ref<HTMLDivElement | null>
  editor: Ref<Editor | undefined>
  editorFactory: Ref<GetEditor | undefined>
  loading: Ref<boolean>
  mdxPortals: MdxPortalStore
}

export interface UseEditorReturn {
  loading: Ref<boolean>
  get: () => Editor | undefined
}
