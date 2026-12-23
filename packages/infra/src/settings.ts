/** The decoded configuration as a service. Boot fails with the offending variable names. */
import { Context, Layer } from "effect"
import { type AppConfigShape, appConfig } from "./config.ts"

export class Settings extends Context.Service<Settings, AppConfigShape>()("infra/Settings") {}

export const SettingsLive = Layer.effect(Settings, appConfig)
