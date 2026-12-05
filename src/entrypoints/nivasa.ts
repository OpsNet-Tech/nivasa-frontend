import "@webcomponents/scoped-custom-element-registry/scoped-custom-element-registry.min";
import "../resources/scoped-registry-ready";
import "../resources/append-ha-style";

import type {
  NivasaLovelaceHostOptions,
  NivasaLovelaceMount,
} from "../nivasa/panel";
import { mountNivasaLovelace } from "../nivasa/panel";
import { NivasaClient } from "../nivasa/client";
import type * as LovelaceCardHelpers from "../panels/lovelace/custom-card-helpers";
import { computeLocalize } from "../common/translations/localize";
import englishTranslations from "../translations/en.json";

/**
 * Small browser bridge for the Nivasa tenant shell. The tenant application
 * owns authentication and passes a short-lived token provider into the
 * Nivasa client; no Home Assistant Core bootstrap or login flow is started.
 */
declare global {
  interface Window {
    NivasaLovelace?: {
      mount: (
        container: HTMLElement,
        options: NivasaLovelaceHostOptions
      ) => Promise<NivasaLovelaceMount>;
      createClient: (
        options: ConstructorParameters<typeof NivasaClient>[0]
      ) => NivasaClient;
      loadCardHelpers: () => Promise<
        typeof LovelaceCardHelpers
      >;
    };
  }
}

const flattenTranslations = (
  source: Record<string, unknown>,
  prefix = "",
  output: Record<string, string> = {}
): Record<string, string> => {
  Object.entries(source).forEach(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      output[path] = value;
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      flattenTranslations(value as Record<string, unknown>, path, output);
    }
  });
  return output;
};

const englishResources = {
  en: flattenTranslations(englishTranslations as unknown as Record<string, unknown>),
};
const englishLocalize = computeLocalize(
  document.createElement("div"),
  "en",
  englishResources
);

const mountWithEnglishTranslations: typeof mountNivasaLovelace = async (
  container,
  options
) => {
  const localize = await englishLocalize;
  return mountNivasaLovelace(container, {
    ...options,
    hass: {
      ...options.hass,
      language: "en",
      selectedLanguage: "en",
      localize,
      loadBackendTranslation: async () => localize,
      loadFragmentTranslation: async () => localize,
    },
  });
};

Object.assign(window, {
  NivasaLovelace: {
    mount: mountWithEnglishTranslations,
    createClient: (
      options: ConstructorParameters<typeof NivasaClient>[0]
    ) => new NivasaClient(options),
    loadCardHelpers: () => import("../panels/lovelace/custom-card-helpers"),
  },
  loadCardHelpers: () => import("../panels/lovelace/custom-card-helpers"),
});

// Register the native panel only after the scoped registry and shared styles
// are ready. The panel module itself registers hui-root and native card/editor
// elements without booting the Home Assistant Core application shell.
void import("../panels/lovelace/ha-panel-lovelace");
