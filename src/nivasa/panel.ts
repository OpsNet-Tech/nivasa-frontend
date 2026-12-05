/**
 * Mount the upstream Lovelace panel inside a Nivasa-owned application shell.
 *
 * This is deliberately a panel host, not a Home Assistant Core emulator:
 * identity, authorization and dashboard persistence remain Nivasa-owned.
 * Unsupported Core APIs fail closed instead of silently pretending to work.
 */
import type { Connection } from "home-assistant-js-websocket";
import { computeFormatFunctions } from "../common/translations/entity-state";
import type { CurrentUser, HomeAssistant, PanelInfo, Route } from "../types";
import type { NivasaClient } from "./client";
import { registerNivasaConnection } from "./connection";
import { buildNivasaRegistrySnapshot } from "./registry";

export type NivasaLovelaceContext = Pick<
  HomeAssistant,
  | "language"
  | "selectedLanguage"
  | "locale"
  | "localize"
  | "translationMetadata"
  | "loadBackendTranslation"
  | "loadFragmentTranslation"
  | "config"
  | "auth"
  | "themes"
  | "selectedTheme"
  | "dockedSidebar"
  | "kioskMode"
  | "enableShortcuts"
  | "vibrate"
  | "suspendWhenHidden"
  | "panelUrl"
> & Pick<Partial<HomeAssistant>, "user" | "userData" | "systemData">;

export interface NivasaLovelaceHostOptions {
  /** Existing Nivasa-authenticated client, scoped to exactly one tenant/home. */
  client: NivasaClient;
  /** Nivasa shell supplies the presentation context required by native cards. */
  hass: NivasaLovelaceContext;
  /** Optional host-owned panel container. Defaults to the supplied element. */
  panel?: Partial<PanelInfo>;
  /** Poll interval for canonical entity state and registry refresh. */
  pollIntervalMs?: number;
}

export interface NivasaLovelaceMount {
  element: HTMLElement;
  hass: HomeAssistant;
  refresh: () => Promise<void>;
  unmount: () => void;
}

const unsupported = (api: string): never => {
  throw new Error(`Nivasa Lovelace does not expose Home Assistant Core API: ${api}`);
};

/**
 * The native panel only needs a connection identity for the Nivasa provider
 * lookup. Core WebSocket operations are intentionally unavailable.
 */
const createConnectionIdentity = (): Connection =>
  ({
    sendMessage: () => unsupported("sendMessage"),
    sendMessagePromise: () => Promise.reject(new Error("Home Assistant Core WebSocket is not available in Nivasa")),
    subscribeEvents: () => Promise.resolve(() => undefined),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    close: () => undefined,
    ping: () => Promise.resolve(),
    state: "connected",
  }) as unknown as Connection;

const defaultPanel: PanelInfo = {
  component_name: "lovelace",
  config: { mode: "storage" },
  icon: "mdi:view-dashboard",
  title: "Dashboard",
  // A non-Core dashboard path makes the upstream panel release its update
  // subscription when the Nivasa host unmounts or switches home/tenant.
  url_path: "nivasa",
  default_visible: true,
  show_in_sidebar: false,
};

export async function mountNivasaLovelace(
  container: HTMLElement,
  options: NivasaLovelaceHostOptions
): Promise<NivasaLovelaceMount> {
  const connection = createConnectionIdentity();
  registerNivasaConnection(connection, options.client);

  const [initialStates, initialEntities, capabilities] = await Promise.all([
    options.client.getStates(),
    options.client.getEntities(),
    options.client.getCapabilities(),
  ]);
  const initial = buildNivasaRegistrySnapshot(initialStates, initialEntities);
  const currentUser = options.hass.user as CurrentUser | undefined;
  const localize = options.hass.localize;
  const locale = options.hass.locale;
  const config = options.hass.config;
  const formatters = await computeFormatFunctions(
    localize,
    locale,
    config,
    initial.entities as HomeAssistant["entities"],
    initial.devices as HomeAssistant["devices"],
    {},
    {}
  );

  const hass = {
    ...options.hass,
    connection,
    ...formatters,
    user: {
      id: currentUser?.id ?? "nivasa",
      name: currentUser?.name ?? "Nivasa user",
      is_owner: currentUser?.is_owner ?? false,
      // Home Assistant uses this flag to expose the native dashboard editor.
      // Nivasa computes it from the active home membership on the server.
      is_admin: capabilities.dashboard.edit,
      credentials: currentUser?.credentials ?? [],
      mfa_modules: currentUser?.mfa_modules ?? [],
    },
    connected: true,
    debugConnection: false,
    states: initial.states,
    entities: initial.entities as HomeAssistant["entities"],
    devices: initial.devices as HomeAssistant["devices"],
    areas: {},
    floors: {},
    services: {},
    panels: {
      lovelace: {
        ...defaultPanel,
        ...options.panel,
        config: { mode: "storage", ...options.panel?.config },
      },
    },
    callService: async () => unsupported("callService"),
    callApi: async () => unsupported("callApi"),
    callApiRaw: async () => unsupported("callApiRaw"),
    fetchWithAuth: async () => unsupported("fetchWithAuth"),
    sendWS: () => unsupported("sendWS"),
    callWS: async () => unsupported("callWS"),
    hassUrl: (path = "") => path,
  } as HomeAssistant;

  await import("../panels/lovelace/ha-panel-lovelace");
  const panel = document.createElement("ha-panel-lovelace") as HTMLElement & {
    hass?: HomeAssistant;
    panel?: PanelInfo;
    route?: Route;
    narrow?: boolean;
    embedded?: boolean;
  };
  panel.hass = hass;
  panel.panel = hass.panels.lovelace;
  panel.route = { prefix: "/lovelace", path: "/" };
  panel.narrow = container.clientWidth < 600;
  panel.embedded = true;
  const onViewNavigate = (event: Event) => {
    const path = (event as CustomEvent<{ path?: string }>).detail?.path ?? "";
    if (!panel.route) return;
    panel.route = { ...panel.route, path: path ? `/${path}` : "/" };
  };
  panel.addEventListener("view-navigate", onViewNavigate);
  container.replaceChildren(panel);

  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let inFlight = false;
  let resizeObserver: ResizeObserver | undefined;
  const updateNarrow = () => {
    panel.narrow = container.clientWidth < 600;
  };
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(updateNarrow);
    resizeObserver.observe(container);
  } else {
    window.addEventListener("resize", updateNarrow);
  }
  const interval = Math.max(1000, Math.min(options.pollIntervalMs ?? 5000, 60000));

  const refresh = async () => {
    if (!active) return;
    const requestController = new AbortController();
    controller = requestController;
    try {
      const [states, entities] = await Promise.all([
        options.client.getStates(requestController.signal),
        options.client.getEntities(requestController.signal),
      ]);
      const snapshot = buildNivasaRegistrySnapshot(states, entities);
      if (!active || requestController.signal.aborted) return;
      const updatedFormatters = await computeFormatFunctions(
        localize,
        locale,
        config,
        snapshot.entities as HomeAssistant["entities"],
        snapshot.devices as HomeAssistant["devices"],
        {},
        {}
      );
      if (!active || requestController.signal.aborted) return;
      Object.assign(hass, {
        states: snapshot.states,
        entities: snapshot.entities,
        devices: snapshot.devices,
        ...updatedFormatters,
      });
      panel.hass = { ...hass };
    } finally {
      if (controller === requestController) controller = undefined;
    }
  };

  const poll = async () => {
    if (!active || inFlight) return;
    inFlight = true;
    try {
      await refresh();
    } catch (error) {
      if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
      // Keep the last known snapshot visible; host may surface this event.
      container.dispatchEvent(new CustomEvent("nivasa-lovelace-error", {
        detail: error,
        bubbles: true,
        composed: true,
      }));
    } finally {
      inFlight = false;
      if (active) timer = setTimeout(poll, interval);
    }
  };
  timer = setTimeout(poll, interval);

  return {
    element: panel,
    hass,
    refresh,
    unmount: () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
      controller?.abort();
      resizeObserver?.disconnect();
      if (!resizeObserver) window.removeEventListener("resize", updateNarrow);
      panel.removeEventListener("view-navigate", onViewNavigate);
      panel.remove();
    },
  };
}
