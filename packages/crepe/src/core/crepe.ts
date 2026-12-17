import type { CrepeFeatureConfig } from '../feature'

import { applyConfig } from '../default-config'
import { CrepeFeature, defaultFeatures } from '../feature'
import { featureOf } from '../feature/loader'
import { CrepeBuilder, type CrepeBuilderConfig } from './builder'

/// The crepe editor configuration.
export interface CrepeConfig extends CrepeBuilderConfig {
  /// Enable/disable specific features. A feature that works on a format
  /// of the `exclude` option stays off.
  features?: Partial<Record<CrepeFeature, boolean>>

  /// Configure individual features.
  featureConfigs?: CrepeFeatureConfig
}

/// The crepe editor class.
export class Crepe extends CrepeBuilder {
  /// This is an alias for the `CrepeFeature` enum.
  static Feature = CrepeFeature

  /// The constructor of the crepe editor.
  /// You can pass configs to the editor to configure the editor.
  /// The constructor does not create the editor. Call `create` to create
  /// it.
  constructor({
    features = {},
    featureConfigs = {},
    ...crepeBuilderConfig
  }: CrepeConfig = {}) {
    super(crepeBuilderConfig)

    const finalConfigs = applyConfig(featureConfigs)

    const enabledFeatures = Object.entries({
      ...defaultFeatures,
      ...features,
    })
      .filter(([, enabled]) => enabled)
      .map(([feature]) => feature as CrepeFeature)

    enabledFeatures.forEach((feature) => {
      const config = (finalConfigs as Partial<Record<CrepeFeature, never>>)[
        feature
      ]
      this.addFeature(featureOf(feature), config)
    })
  }
}
