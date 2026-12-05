/**
 * Nivasa transport boundary for the Home Assistant frontend.
 *
 * The frontend consumes Nivasa's own identity, home scope and canonical
 * entities. This client intentionally implements only the documented
 * /v1/lovelace REST contract; it is not a Home Assistant Core/WebSocket shim.
 */
export interface NivasaCapabilities {
  dashboard: {
    view: boolean;
    edit: boolean;
  };
  devices: {
    viewState: boolean;
    operate: boolean;
    configure: boolean;
  };
  history: {
    view: boolean;
  };
}

export interface NivasaEntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed: string | null;
  last_updated: string | null;
}

export interface NivasaDashboardConfig {
  title?: string;
  views: Record<string, unknown>[];
  resources?: Record<string, unknown>[];
  _nivasa?: {
    dashboard_id: string | null;
    version: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface NivasaEntityRegistryEntry {
  entity_id: string;
  unique_id: string;
  name: string;
  platform: "nivasa";
  device_id: string;
  entity_category: string | null;
  disabled_by: string | null;
}

export interface NivasaHistorySample {
  entity_id: string;
  state: string;
  last_changed: string;
  last_updated: string;
  attributes: Record<string, unknown>;
}

export interface NivasaHistoryResult {
  entity_id: string;
  samples: NivasaHistorySample[];
}

export interface NivasaClientOptions {
  /** Absolute API origin, for example https://api.example.com. */
  baseUrl: string;
  /** Selected tenant ID. Required by Nivasa tenant-context authorization. */
  tenantId: string;
  /** Selected home ID. The server still resolves and authorizes membership. */
  homeId: string;
  /** Obtain a current Nivasa access token; never persist tokens in this client. */
  getAccessToken: () => string | Promise<string>;
  /** Injectable fetch implementation for tests and host environments. */
  fetchImpl?: typeof fetch;
  /** State refresh cadence. Defaults to five seconds. */
  pollIntervalMs?: number;
}

export interface NivasaStateSubscription {
  unsubscribe: () => void;
}

export class NivasaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly path: string
  ) {
    super(message);
    this.name = "NivasaApiError";
  }
}

const DEFAULT_POLL_INTERVAL = 5_000;
const MAX_POLL_INTERVAL = 60_000;

export class NivasaClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly pollIntervalMs: number;
  private dashboardMetadata?: { dashboard_id: string | null; version: number };

  private _rememberDashboardMetadata(config: NivasaDashboardConfig): void {
    const incoming = config._nivasa;
    if (!incoming) return;
    const current = this.dashboardMetadata;
    if (
      current &&
      ((current.dashboard_id && !incoming.dashboard_id) ||
        (current.dashboard_id === incoming.dashboard_id &&
          incoming.version < current.version))
    ) {
      return;
    }
    this.dashboardMetadata = {
      dashboard_id: incoming.dashboard_id,
      version: incoming.version,
    };
  }

  constructor(private readonly options: NivasaClientOptions) {
    const parsed = new URL(options.baseUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new TypeError("Nivasa API URL must use HTTP or HTTPS");
    }
    if (!options.tenantId.trim()) {
      throw new TypeError("A selected Nivasa tenant ID is required");
    }
    if (!options.homeId.trim()) {
      throw new TypeError("A selected Nivasa home ID is required");
    }
    this.baseUrl = parsed.toString().replace(/\/$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
    const interval = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL;
    if (!Number.isFinite(interval) || interval < 1_000 || interval > MAX_POLL_INTERVAL) {
      throw new RangeError("pollIntervalMs must be between 1000 and 60000");
    }
    this.pollIntervalMs = interval;
  }

  private async _request<T>(
    path: string,
    init: RequestInit = {},
    signal?: AbortSignal
  ): Promise<T> {
    const token = await this.options.getAccessToken();
    if (!token?.trim()) {
      throw new NivasaApiError("Nivasa session is not authenticated", 401, path);
    }
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    headers.set("Authorization", `Bearer ${token}`);
    headers.set("x-nivasa-tenant-id", this.options.tenantId);
    headers.set("x-nivasa-home-id", this.options.homeId);
    if (init.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const response = await this.fetchImpl(`${this.baseUrl}/v1/lovelace${path}`, {
      ...init,
      headers,
      credentials: "omit",
      cache: "no-store",
      signal: signal ?? init.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new NivasaApiError(
        detail || `Nivasa API request failed (${response.status})`,
        response.status,
        path
      );
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  async getConfig(signal?: AbortSignal): Promise<NivasaDashboardConfig> {
    const config = await this._request<NivasaDashboardConfig>("/config", {}, signal);
    this._rememberDashboardMetadata(config);
    return config;
  }

  getCapabilities(signal?: AbortSignal): Promise<NivasaCapabilities> {
    return this._request<NivasaCapabilities>("/capabilities", {}, signal);
  }

  getStates(signal?: AbortSignal): Promise<NivasaEntityState[]> {
    return this._request<NivasaEntityState[]>("/states", {}, signal);
  }

  getEntities(signal?: AbortSignal): Promise<NivasaEntityRegistryEntry[]> {
    return this._request<NivasaEntityRegistryEntry[]>("/entities", {}, signal);
  }

  getHistory(
    entityId: string,
    options: { from?: Date; to?: Date; limit?: number } = {},
    signal?: AbortSignal
  ): Promise<NivasaHistoryResult[]> {
    const query = new URLSearchParams({ entity_id: entityId });
    if (options.from) query.set("from", options.from.toISOString());
    if (options.to) query.set("to", options.to.toISOString());
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    return this._request<NivasaHistoryResult[]>(`/history?${query.toString()}`, {}, signal);
  }

  async saveConfig(config: NivasaDashboardConfig): Promise<NivasaDashboardConfig> {
    // Lovelace keeps its immutable rawConfig after save. Keep the authoritative
    // dashboard ID/version in the client so repeated saves do not POST twice
    // or reuse a stale optimistic version from that original config object.
    const dashboardId =
      this.dashboardMetadata?.dashboard_id ?? config._nivasa?.dashboard_id;
    const expectedVersion =
      this.dashboardMetadata?.version ?? config._nivasa?.version;
    const saved = dashboardId
      ? await this._request<NivasaDashboardConfig>("/config", {
          method: "PUT",
          body: JSON.stringify({
            config,
            dashboardId,
            expectedVersion,
          }),
        })
      : await this._request<NivasaDashboardConfig>("/config", {
          method: "POST",
          body: JSON.stringify({ config }),
        });
    this._rememberDashboardMetadata(saved);
    return saved;
  }

  /** Poll dashboard config and notify only when the persisted version changes. */
  subscribeConfig(
    listener: (config: NivasaDashboardConfig) => void,
    onError?: (error: unknown) => void
  ): NivasaStateSubscription {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let inFlight = false;
    let previous = "";
    const poll = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      controller = new AbortController();
      try {
        const config = await this.getConfig(controller.signal);
        if (!active) return;
        const fingerprint = JSON.stringify(config);
        if (fingerprint !== previous) {
          previous = fingerprint;
          listener(config);
        }
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === "AbortError")) {
          onError?.(error);
        }
      } finally {
        inFlight = false;
        controller = undefined;
        if (active) timer = setTimeout(poll, this.pollIntervalMs);
      }
    };
    void poll();
    return {
      unsubscribe: () => {
        active = false;
        if (timer !== undefined) clearTimeout(timer);
        controller?.abort();
      },
    };
  }

  /**
   * Poll home-scoped states and publish only changed snapshots. Polling is
   * intentionally bounded and serialized so slow requests never overlap.
   */
  subscribeStates(
    listener: (states: NivasaEntityState[]) => void,
    onError?: (error: unknown) => void
  ): NivasaStateSubscription {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let inFlight = false;
    let previous = "";

    const poll = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      controller = new AbortController();
      try {
        const states = await this.getStates(controller.signal);
        const fingerprint = JSON.stringify(states);
        if (fingerprint !== previous) {
          previous = fingerprint;
          listener(states);
        }
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === "AbortError")) {
          onError?.(error);
        }
      } finally {
        inFlight = false;
        controller = undefined;
        if (active) timer = setTimeout(poll, this.pollIntervalMs);
      }
    };

    void poll();
    return {
      unsubscribe: () => {
        active = false;
        if (timer !== undefined) clearTimeout(timer);
        controller?.abort();
      },
    };
  }
}
