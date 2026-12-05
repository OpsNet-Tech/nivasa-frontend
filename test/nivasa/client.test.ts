import { afterEach, describe, expect, it, vi } from "vitest";
import { NivasaClient, type NivasaDashboardConfig } from "../../src/nivasa/client";
import type { NivasaApiError } from "../../src/nivasa/client";

const response = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("NivasaClient", () => {
  afterEach(() => vi.restoreAllMocks());

  it("scopes every request to the selected tenant, home and bearer session", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response([]));
    const client = new NivasaClient({
      baseUrl: "https://api.example.test/",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "access-token",
      fetchImpl,
    });

    await client.getStates();

    const [url, init] = fetchImpl.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(url).toBe("https://api.example.test/v1/lovelace/states");
    expect(headers.get("Authorization")).toBe("Bearer access-token");
    expect(headers.get("x-nivasa-tenant-id")).toBe("tenant-123");
    expect(headers.get("x-nivasa-home-id")).toBe("home-123");
    expect(init?.credentials).toBe("omit");
    expect(init?.cache).toBe("no-store");
  });

  it("loads server-authorized dashboard capabilities", async () => {
    const capabilities = {
      dashboard: { view: true, edit: false },
      devices: { viewState: true, operate: false, configure: false },
      history: { view: false },
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response(capabilities));
    const client = new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
      fetchImpl,
    });

    await expect(client.getCapabilities()).resolves.toEqual(capabilities);
    expect(String(fetchImpl.mock.calls[0][0])).toBe(
      "https://api.example.test/v1/lovelace/capabilities"
    );
  });

  it("creates a dashboard when no Nivasa dashboard ID exists", async () => {
    const config: NivasaDashboardConfig = {
      title: "Overview",
      views: [],
      _nivasa: { dashboard_id: null, version: 0 },
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response(config));
    const client = new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
      fetchImpl,
    });

    await client.saveConfig(config);

    expect(fetchImpl.mock.calls[0][1]?.method).toBe("POST");
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({ config });
  });

  it("keeps the created dashboard ID and version for later saves", async () => {
    const initial: NivasaDashboardConfig = {
      title: "Overview",
      views: [],
      _nivasa: { dashboard_id: null, version: 0 },
    };
    const savedV1: NivasaDashboardConfig = {
      ...initial,
      _nivasa: { dashboard_id: "f8c22bd1-5c4e-4d6d-9e9f-1b1a2a3b4c5d", version: 1 },
    };
    const savedV2: NivasaDashboardConfig = {
      ...initial,
      _nivasa: { dashboard_id: "f8c22bd1-5c4e-4d6d-9e9f-1b1a2a3b4c5d", version: 2 },
    };
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(response(initial))
      .mockResolvedValueOnce(response(savedV1))
      .mockResolvedValueOnce(response(initial))
      .mockResolvedValueOnce(response(savedV2));
    const client = new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
      fetchImpl,
    });

    await client.getConfig();
    await client.saveConfig(initial);
    await client.getConfig();
    await client.saveConfig(initial);

    expect(fetchImpl.mock.calls[1][1]?.method).toBe("POST");
    expect(fetchImpl.mock.calls[3][1]?.method).toBe("PUT");
    expect(JSON.parse(String(fetchImpl.mock.calls[3][1]?.body))).toMatchObject({
      dashboardId: savedV1._nivasa?.dashboard_id,
      expectedVersion: 1,
    });
  });

  it("uses optimistic version checks when updating a dashboard", async () => {
    const config: NivasaDashboardConfig = {
      title: "Overview",
      views: [],
      _nivasa: { dashboard_id: "f8c22bd1-5c4e-4d6d-9e9f-1b1a2a3b4c5d", version: 4 },
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response(config));
    const client = new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
      fetchImpl,
    });

    await client.saveConfig(config);

    expect(fetchImpl.mock.calls[0][1]?.method).toBe("PUT");
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toMatchObject({
      dashboardId: config._nivasa?.dashboard_id,
      expectedVersion: 4,
      config,
    });
  });


  it("aborts an in-flight config poll when the subscription is released", async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          requestSignal = init?.signal as AbortSignal;
          requestSignal.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true }
          );
        })
    );
    const client = new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
      fetchImpl,
    });

    const subscription = client.subscribeConfig(() => {
      throw new Error("An unmounted dashboard must not receive config updates");
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(requestSignal).toBeDefined();

    subscription.unsubscribe();

    expect(requestSignal?.aborted).toBe(true);
  });

  it("encodes history query parameters", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response([]));
    const client = new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
      fetchImpl,
    });

    await client.getHistory("sensor.room temperature", {
      from: new Date("2026-12-01T00:00:00.000Z"),
      to: new Date("2026-12-02T00:00:00.000Z"),
      limit: 200,
    });

    const url = String(fetchImpl.mock.calls[0][0]);
    expect(url).toContain("entity_id=sensor.room+temperature");
    expect(url).toContain("limit=200");
  });

  it("surfaces authorization and server errors without hiding status", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Forbidden", { status: 403 })
    );
    const client = new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
      fetchImpl,
    });

    await expect(client.getStates()).rejects.toMatchObject({
      name: "NivasaApiError",
      status: 403,
      path: "/states",
      message: "Forbidden",
    } satisfies Partial<NivasaApiError>);
  });

  it("rejects missing home scope and insecure URL schemes", () => {
    expect(() => new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: " ",
      homeId: "home-123",
      getAccessToken: () => "token",
    })).toThrow("selected Nivasa tenant ID");

    expect(() => new NivasaClient({
      baseUrl: "https://api.example.test",
      tenantId: "tenant-123",
      homeId: " ",
      getAccessToken: () => "token",
    })).toThrow("selected Nivasa home ID");

    const javascriptUrl = ["java", "script"].join("") + ":alert(1)";
    expect(() => new NivasaClient({
      baseUrl: javascriptUrl,
      tenantId: "tenant-123",
      homeId: "home-123",
      getAccessToken: () => "token",
    })).toThrow("HTTP or HTTPS");
  });
});
