import {
  configureLinkTooltip,
  linkTooltipConfig,
  linkTooltipPlugin,
} from '@milkdown/kit/component/link-tooltip'

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'

import {
  crepeFeatureConfig,
  onCrepeLocale,
  useCrepeLocale,
} from '../../core/slice'
import { copyIcon, editIcon, removeIcon, confirmIcon } from '../../icons'
import { CrepeFeature } from '../index'

interface LinkTooltipConfig {
  linkIcon: string
  editButton: string
  removeButton: string
  confirmButton: string
  inputPlaceholder: string
  /// Accessible names of the buttons, for localization. Each name
  /// defaults to its English label.
  copyLabel: string
  editLabel: string
  removeLabel: string
  confirmLabel: string
  onCopyLink: (link: string) => void
}

export type LinkTooltipFeatureConfig = Partial<LinkTooltipConfig>

export const linkTooltip: DefineFeature<LinkTooltipFeatureConfig> = (
  editor,
  config
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.LinkTooltip))
    .config(configureLinkTooltip)
    .config((ctx) => {
      const texts = (locale: CrepeLocale) => ({
        inputPlaceholder:
          config?.inputPlaceholder ?? locale['link.placeholder'],
        copyLabel: config?.copyLabel ?? locale['link.copy'],
        editLabel: config?.editLabel ?? locale['link.edit'],
        removeLabel: config?.removeLabel ?? locale['link.remove'],
        confirmLabel: config?.confirmLabel ?? locale['common.confirm'],
      })
      ctx.update(linkTooltipConfig.key, (prev) => ({
        ...prev,
        linkIcon: config?.linkIcon ?? copyIcon,
        editButton: config?.editButton ?? editIcon,
        removeButton: config?.removeButton ?? removeIcon,
        confirmButton: config?.confirmButton ?? confirmIcon,
        onCopyLink: config?.onCopyLink ?? (() => {}),
        ...texts(useCrepeLocale(ctx)),
      }))
      // Only the texts are set again, so what the host has set on the
      // config since then stays.
      onCrepeLocale(ctx, (locale) => {
        ctx.update(linkTooltipConfig.key, (prev) => ({
          ...prev,
          ...texts(locale),
        }))
      })
    })
    .use(linkTooltipPlugin)
}

linkTooltip.requires = ['Link']
