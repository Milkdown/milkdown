import { $ctx } from '@milkdown/utils'

import { withMeta } from '../__internal__/meta'

export interface ImageBlockConfig {
  imageIcon: string | undefined
  captionIcon: string | undefined
  uploadButton: string | undefined
  confirmButton: string | undefined
  uploadPlaceholderText: string
  captionPlaceholderText: string
  onUpload: (file: File) => Promise<string>
  proxyDomURL?: (url: string) => Promise<string> | string
  onImageLoadError?: (event: Event) => void | Promise<void>
  maxWidth?: number
  maxHeight?: number
  /// Whether the image can be resized. A resize is saved in the alt of the
  /// image, as in `![alt|0.75](src)`. When it is `false`, the resize handle
  /// is hidden, and the alt is read and written as plain alt text, so the
  /// markdown has no ratio that other tools would show.
  resizable?: boolean
}

export const defaultImageBlockConfig: ImageBlockConfig = {
  imageIcon: '🌌',
  captionIcon: '💬',
  uploadButton: 'Upload file',
  confirmButton: 'Confirm ⏎',
  uploadPlaceholderText: 'or paste the image link ...',
  captionPlaceholderText: 'Image caption',
  onUpload: (file) => Promise.resolve(URL.createObjectURL(file)),
  resizable: true,
}

export const imageBlockConfig = $ctx(
  defaultImageBlockConfig,
  'imageBlockConfigCtx'
)

withMeta(imageBlockConfig, {
  displayName: 'Config<image-block>',
  group: 'ImageBlock',
})
