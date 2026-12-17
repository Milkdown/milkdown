import {
  imageBlockComponent,
  imageBlockConfig,
} from '@milkdown/kit/component/image-block'
import {
  imageInlineComponent,
  inlineImageConfig,
} from '@milkdown/kit/component/image-inline'

import type { DefineFeature } from '../shared'

import { crepeFeatureConfig, useCrepeLocale } from '../../core/slice'
import { captionIcon, imageIcon, confirmIcon } from '../../icons'
import { escapeHtml } from '../../utils/html'
import { CrepeFeature } from '../index'

interface ImageBlockConfig {
  onUpload: (file: File) => Promise<string>
  proxyDomURL: (url: string) => Promise<string> | string

  inlineImageIcon: string
  inlineConfirmButton: string
  inlineUploadButton: string
  inlineUploadPlaceholderText: string
  inlineOnUpload: (file: File) => Promise<string>

  blockImageIcon: string
  blockConfirmButton: string
  blockCaptionIcon: string
  blockUploadButton: string
  blockCaptionPlaceholderText: string
  blockUploadPlaceholderText: string
  blockOnUpload: (file: File) => Promise<string>
  onImageLoadError: (event: Event) => void | Promise<void>
  maxWidth: number
  maxHeight: number
  /// Whether a block image can be resized. When it is `false`, the alt of
  /// the image is plain alt text, with no ratio in it.
  resizable: boolean
}

export type ImageBlockFeatureConfig = Partial<ImageBlockConfig>

export const imageBlock: DefineFeature<ImageBlockFeatureConfig> = (
  editor,
  config
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.ImageBlock))
    .config((ctx) => {
      const locale = useCrepeLocale(ctx)
      // The buttons take HTML, and a text of the locale is plain.
      ctx.update(inlineImageConfig.key, (value) => ({
        uploadButton:
          config?.inlineUploadButton ?? escapeHtml(locale['image.upload']),
        imageIcon: config?.inlineImageIcon ?? imageIcon,
        confirmButton: config?.inlineConfirmButton ?? confirmIcon,
        uploadPlaceholderText:
          config?.inlineUploadPlaceholderText ?? locale['image.pasteLink'],
        onUpload: config?.inlineOnUpload ?? config?.onUpload ?? value.onUpload,
        proxyDomURL: config?.proxyDomURL,
      }))
      ctx.update(imageBlockConfig.key, (value) => ({
        uploadButton:
          config?.blockUploadButton ?? escapeHtml(locale['image.uploadFile']),
        imageIcon: config?.blockImageIcon ?? imageIcon,
        captionIcon: config?.blockCaptionIcon ?? captionIcon,
        confirmButton:
          config?.blockConfirmButton ?? escapeHtml(locale['common.confirm']),
        captionPlaceholderText:
          config?.blockCaptionPlaceholderText ?? locale['image.caption'],
        uploadPlaceholderText:
          config?.blockUploadPlaceholderText ?? locale['image.pasteLink'],
        onUpload: config?.blockOnUpload ?? config?.onUpload ?? value.onUpload,
        proxyDomURL: config?.proxyDomURL,
        onImageLoadError: config?.onImageLoadError ?? value.onImageLoadError,
        maxWidth: config?.maxWidth,
        maxHeight: config?.maxHeight,
        resizable: config?.resizable ?? value.resizable,
      }))
    })
    .use(imageBlockComponent)
    .use(imageInlineComponent)
}
