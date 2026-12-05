import type { Connection } from "home-assistant-js-websocket";
import { getNivasaClient } from "../../../nivasa/connection";
import type { NivasaDashboardConfig } from "../../../nivasa/client";
import type { HomeAssistant } from "../../../types";
import type { LovelaceResource } from "../resource";
import type { LovelaceStrategyConfig } from "./strategy";
import type {
  LovelaceDashboardBackgroundConfig,
  LovelaceViewRawConfig,
} from "./view";

export interface LovelaceDashboardBaseConfig {}

export interface LovelaceConfig extends LovelaceDashboardBaseConfig {
  background?: LovelaceDashboardBackgroundConfig;
  views: LovelaceViewRawConfig[];
}

export interface LovelaceDashboardStrategyConfig extends LovelaceDashboardBaseConfig {
  strategy: LovelaceStrategyConfig;
}

export interface LegacyLovelaceConfig extends LovelaceConfig {
  resources?: LovelaceResource[];
}

export type LovelaceRawConfig =
  LovelaceConfig | LovelaceDashboardStrategyConfig;

export function isStrategyDashboard(
  config: LovelaceRawConfig
): config is LovelaceDashboardStrategyConfig {
  return "strategy" in config;
}

export const fetchConfig = (
  conn: Connection,
  urlPath: string | null,
  force: boolean
): Promise<LovelaceRawConfig> => {
  const nivasa = getNivasaClient(conn);
  if (nivasa) return nivasa.getConfig() as Promise<LovelaceRawConfig>;
  return conn.sendMessagePromise({ type: "lovelace/config", url_path: urlPath, force });
};

export const saveConfig = async (
  hass: HomeAssistant,
  urlPath: string | null,
  config: LovelaceRawConfig
): Promise<void> => {
  const nivasa = getNivasaClient(hass.connection);
  if (nivasa) {
    await nivasa.saveConfig(config as NivasaDashboardConfig);
    return;
  }
  await hass.callWS({ type: "lovelace/config/save", url_path: urlPath, config });
};

export const deleteConfig = (
  hass: HomeAssistant,
  urlPath: string | null
): Promise<void> =>
  hass.callWS({
    type: "lovelace/config/delete",
    url_path: urlPath,
  });
