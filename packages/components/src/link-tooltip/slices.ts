import type { Mark } from '@milkdown/prose/model'

import { $ctx } from '@milkdown/utils'

import { withMeta } from '../__internal__/meta'

export interface LinkToolTipState {
  mode: 'preview' | 'edit'
}

const defaultState: LinkToolTipState = {
  mode: 'preview',
}

export const linkTooltipState = $ctx({ ...defaultState }, 'linkTooltipStateCtx')

withMeta(linkTooltipState, {
  displayName: 'State<link-tooltip>',
  group: 'LinkTooltip',
})

export interface LinkTooltipAPI {
  addLink: (from: number, to: number) => void
  editLink: (mark: Mark, from: number, to: number) => void
  removeLink: (from: number, to: number) => void
}

const defaultAPI: LinkTooltipAPI = {
  addLink: () => {},
  editLink: () => {},
  removeLink: () => {},
}

export const linkTooltipAPI = $ctx({ ...defaultAPI }, 'linkTooltipAPICtx')

withMeta(linkTooltipAPI, {
  displayName: 'API<link-tooltip>',
  group: 'LinkTooltip',
})

export interface LinkTooltipConfig {
  linkIcon: string
  editButton: string
  confirmButton: string
  removeButton: string
  onCopyLink: (link: string) => void
  inputPlaceholder: string
  /// The accessible names of the buttons, rendered as `title` and
  /// `aria-label`, for localization. The buttons often show only an
  /// icon, so without a name a screen reader announces nothing useful.
  /// Each defaults to its English name.
  copyLabel?: string
  editLabel?: string
  removeLabel?: string
  confirmLabel?: string
}

const defaultConfig: LinkTooltipConfig = {
  linkIcon: '🔗',
  editButton: '✎',
  removeButton: '⌫',
  confirmButton: 'Confirm ⏎',
  onCopyLink: () => {},
  inputPlaceholder: 'Paste link...',
  copyLabel: 'Copy link',
  editLabel: 'Edit link',
  removeLabel: 'Remove link',
  confirmLabel: 'Confirm',
}

/// @internal
/// The `title` and the `aria-label` of a button of the tooltip.
export function linkTooltipLabel(
  config: LinkTooltipConfig,
  key: 'copyLabel' | 'editLabel' | 'removeLabel' | 'confirmLabel'
) {
  const label = config[key] ?? defaultConfig[key]
  return { role: 'button', title: label, 'aria-label': label }
}

export const linkTooltipConfig = $ctx(
  {
    ...defaultConfig,
  },
  'linkTooltipConfigCtx'
)

withMeta(linkTooltipConfig, {
  displayName: 'Config<link-tooltip>',
  group: 'LinkTooltip',
})
