import {
  imageBlockComponent,
  imageBlockConfig,
} from '@milkdown/kit/component/image-block'
import {
  imageInlineComponent,
  inlineImageConfig,
} from '@milkdown/kit/component/image-inline'
import { uploadPlugin } from '@milkdown/kit/plugin/upload'

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'

import {
  crepeFeatureConfig,
  onCrepeLocale,
  useCrepeLocale,
} from '../../core/slice'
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
      // The buttons take HTML, and a text of the locale is plain.
      const inlineTexts = (locale: CrepeLocale) => ({
        uploadButton:
          config?.inlineUploadButton ?? escapeHtml(locale['image.upload']),
        uploadPlaceholderText:
          config?.inlineUploadPlaceholderText ?? locale['image.pasteLink'],
      })
      const blockTexts = (locale: CrepeLocale) => ({
        uploadButton:
          config?.blockUploadButton ?? escapeHtml(locale['image.uploadFile']),
        confirmButton:
          config?.blockConfirmButton ?? escapeHtml(locale['common.confirm']),
        captionPlaceholderText:
          config?.blockCaptionPlaceholderText ?? locale['image.caption'],
        uploadPlaceholderText:
          config?.blockUploadPlaceholderText ?? locale['image.pasteLink'],
      })
      const locale = useCrepeLocale(ctx)
      ctx.update(inlineImageConfig.key, (value) => ({
        imageIcon: config?.inlineImageIcon ?? imageIcon,
        confirmButton: config?.inlineConfirmButton ?? confirmIcon,
        onUpload: config?.inlineOnUpload ?? config?.onUpload ?? value.onUpload,
        proxyDomURL: config?.proxyDomURL,
        ...inlineTexts(locale),
      }))
      ctx.update(imageBlockConfig.key, (value) => ({
        imageIcon: config?.blockImageIcon ?? imageIcon,
        captionIcon: config?.blockCaptionIcon ?? captionIcon,
        onUpload: config?.blockOnUpload ?? config?.onUpload ?? value.onUpload,
        proxyDomURL: config?.proxyDomURL,
        onImageLoadError: config?.onImageLoadError ?? value.onImageLoadError,
        maxWidth: config?.maxWidth,
        maxHeight: config?.maxHeight,
        resizable: config?.resizable ?? value.resizable,
        ...blockTexts(locale),
      }))
      // Only the texts are set again, so what the host has set on the
      // configs since then stays.
      onCrepeLocale(ctx, (locale) => {
        ctx.update(inlineImageConfig.key, (prev) => ({
          ...prev,
          ...inlineTexts(locale),
        }))
        ctx.update(imageBlockConfig.key, (prev) => ({
          ...prev,
          ...blockTexts(locale),
        }))
      })
    })
    .use(imageBlockComponent)
    .use(imageInlineComponent)
    // It takes over a pasted or dropped image file. See the upload config
    // of the builder.
    .use(uploadPlugin)
}

imageBlock.requires = ['Image']
