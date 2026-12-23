import type { Ctx } from '@milkdown/kit/ctx'

import {
  frontmatter as frontmatterPlugin,
  remarkFrontmatterPlugin,
} from '@milkdown/kit/plugin/frontmatter'

import type { DefineFeature } from '../shared'
import type {
  FrontmatterIssueKind,
  FrontmatterSourceReason,
  FrontmatterViewMode,
  FrontmatterViewTexts,
} from './node-view'
import type { PropertyType } from './properties/model'

import { crepeFeatureConfig, useCrepeLocale } from '../../core/slice'
import { CrepeFeature } from '../index'
import { frontmatterView } from './plugin'
import { PROPERTY_TYPES } from './properties/type-menu'

export {
  FrontmatterCodeView,
  type FrontmatterCodeViewOptions,
} from './code-view'
export {
  FrontmatterView,
  type FrontmatterIssueKind,
  type FrontmatterSourceReason,
  type FrontmatterViewMode,
  type FrontmatterViewOptions,
  type FrontmatterViewTexts,
} from './node-view'
export { frontmatterView, type FrontmatterViewConfig } from './plugin'
export {
  readProperties,
  writeProperty,
  type ListItem,
  type Property,
  type PropertyEdit,
  type PropertyType,
  type ReadResult,
  type SourceReason,
  type WriteResult,
} from './properties/model'

/// The options of the frontmatter feature.
export interface FrontmatterFeatureConfig {
  /// The formats that the editor reads. The default is `['yaml']`. The
  /// first one is the format of a new frontmatter.
  formats?: Array<'yaml' | 'toml'>
  /// The label above the frontmatter. The default is the
  /// `block.frontmatter` text of the locale.
  label?: string
  /// The view that a YAML frontmatter shows first: the table of its
  /// properties, or its source. The default is `'properties'`. A
  /// frontmatter that the table cannot show, and one that is not YAML,
  /// always shows its source.
  defaultView?: FrontmatterViewMode
}

const REASONS: readonly FrontmatterSourceReason[] = [
  'syntax',
  'duplicate',
  'documents',
  'root',
  'key',
  'nested',
  'sequence',
  'anchor',
  'alias',
  'tag',
  'value',
  'write',
]

const ISSUES: FrontmatterIssueKind[] = ['fence', 'cr', 'nul']

function textsOf(ctx: Ctx, label?: string): FrontmatterViewTexts {
  const locale = useCrepeLocale(ctx)
  return {
    label: label ?? locale['block.frontmatter'],
    source: locale['frontmatter.source'],
    empty: locale['frontmatter.empty'],
    invalidNumber: locale['frontmatter.invalidNumber'],
    invalidDate: locale['frontmatter.invalidDate'],
    addItem: locale['frontmatter.addItem'],
    removeItem: locale['frontmatter.removeItem'],
    listItem: locale['frontmatter.listItem'],
    changed: locale['frontmatter.changed'],
    addProperty: locale['frontmatter.addProperty'],
    propertyName: locale['frontmatter.propertyName'],
    typeOf: locale['frontmatter.typeOf'],
    newType: locale['frontmatter.newType'],
    types: Object.fromEntries(
      PROPERTY_TYPES.map((type) => [type, locale[`frontmatter.type.${type}`]])
    ) as Record<PropertyType, string>,
    removeProperty: locale['frontmatter.removeProperty'],
    renameProperty: locale['frontmatter.renameProperty'],
    emptyName: locale['frontmatter.emptyName'],
    duplicateName: locale['frontmatter.duplicateName'],
    longName: locale['frontmatter.longName'],
    writeFailed: locale['frontmatter.writeFailed'],
    flowDatetime: locale['frontmatter.flowDatetime'],
    added: locale['frontmatter.added'],
    removed: locale['frontmatter.removed'],
    moveProperty: locale['frontmatter.moveProperty'],
    moveHint: locale['frontmatter.moveHint'],
    pickedUp: locale['frontmatter.pickedUp'],
    moving: locale['frontmatter.moving'],
    moved: locale['frontmatter.moved'],
    moveCanceled: locale['frontmatter.moveCanceled'],
    moveFirst: locale['frontmatter.moveFirst'],
    moveLast: locale['frontmatter.moveLast'],
    moveComment: locale['frontmatter.moveComment'],
    reasons: Object.fromEntries(
      REASONS.map((reason) => [reason, locale[`frontmatter.reason.${reason}`]])
    ) as Record<FrontmatterSourceReason, string>,
    issues: Object.fromEntries(
      ISSUES.map((kind) => [kind, locale[`frontmatter.issue.${kind}`]])
    ) as Record<FrontmatterIssueKind, string>,
  }
}

/// Read and write the frontmatter of a document: the YAML, or the TOML,
/// between the fences at its start. It uses the plugin of
/// `@milkdown/kit/plugin/frontmatter`.
///
/// A YAML frontmatter shows as a table of its properties, with a toggle
/// to its source. The source is edited in CodeMirror when the CodeMirror
/// feature is enabled too, and is a text block when it is not. The table
/// reads the YAML with the `yaml` package, which only this feature
/// brings.
export const frontmatter: DefineFeature<FrontmatterFeatureConfig> = (
  editor,
  config = {}
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.Frontmatter))
    .config((ctx) => {
      if (config.formats)
        ctx.set(remarkFrontmatterPlugin.options.key, [...config.formats])
    })
    .use(frontmatterPlugin)
    .use(
      frontmatterView((ctx) => ({
        texts: textsOf(ctx, config.label),
        defaultView: config.defaultView ?? 'properties',
      }))
    )
}
