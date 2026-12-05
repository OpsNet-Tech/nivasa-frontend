# Nivasa Frontend Provider

This repository is the Nivasa-maintained fork of Home Assistant Frontend.
The Nivasa provider is a transport boundary, not a Home Assistant Core fork.

## Current implementation

`src/nivasa/client.ts` implements the first REST provider slice against the
NivasaV2 compatibility routes:

| Operation | Nivasa endpoint | Permission enforced by API |
|---|---|---|
| Dashboard read | `GET /v1/lovelace/config` | `dashboard:view` |
| Effective UI capabilities | `GET /v1/lovelace/capabilities` | `dashboard:view` (per-capability checks returned by API) |
| Dashboard create | `POST /v1/lovelace/config` | `dashboard:edit` |
| Dashboard update | `PUT /v1/lovelace/config` | `dashboard:edit`, version checked |
| Live-state snapshot | `GET /v1/lovelace/states` | `device:view_state` |
| Entity discovery | `GET /v1/lovelace/entities` | `device:view_state` |
| Bounded history | `GET /v1/lovelace/history` | `history:view` |

Every request supplies a bearer token from the host application's session
provider and an `x-nivasa-tenant-id` and `x-nivasa-home-id` selector. The API remains authoritative:
it resolves membership, tenant scope, permissions and database RLS. The home
header is never treated as proof of access.

State subscriptions currently use serialized, bounded REST polling. This is
an intentional first transport slice, not a claim of HA WebSocket parity.

## Native Lovelace panel host

`src/nivasa/panel.ts` adds `mountNivasaLovelace(container, options)`.
It imports and mounts the upstream `ha-panel-lovelace` custom element, which
renders the native `hui-root` dashboard and its native card/editor tree. It
does not recreate Lovelace using Nivasa-specific cards.

The host passes the Nivasa-scoped client and a shell-provided Home Assistant
presentation context (locale, translations, config and theme). The adapter reads
home-scoped capabilities from Nivasa and exposes the native dashboard editor only
when the server grants `dashboard:edit`. The adapter
provides a connection identity used only to resolve the Nivasa client from
Lovelace's native config helpers. Core WebSocket methods and service/API calls
fail closed; they are not simulated. Entity state and registry snapshots are
refreshed through the Nivasa REST endpoints, and dashboard reads/writes use
the Nivasa config routes with optimistic version checks.

Example integration shape:

```ts
const client = new NivasaClient({
  baseUrl: apiBaseUrl,
  tenantId: selectedTenant.id,
  homeId: selectedHome.id,
  getAccessToken: () => session.accessToken,
});

const mounted = await mountNivasaLovelace(dashboardContainer, {
  client,
  // Supply the locale, localize function, config, theme and user data
  // already owned by the Nivasa tenant shell.
  hass: tenantShellLovelaceContext,
});

/// On home/tenant switch or logout:
mounted.unmount();
```

The panel runs in embedded mode: native view navigation is routed back through
the Nivasa host rather than changing the tenant URL or browser history. Home
Assistant Core add/device/automation menus remain hidden in this mode.

The host must construct a fresh client and mount for each selected home.
Never put bearer tokens in URLs, dashboard configuration, or persistent
browser storage. The Nivasa API remains the authority for membership,
tenant scope, permissions and RLS.

## Remaining integration work

The native panel mount is an integration milestone, not yet a complete
standalone Nivasa frontend application. The host still needs to provide and
validate the complete presentation context, including locale translations,
user/config/theme data and lifecycle handling for login, token refresh,
tenant/home changes and logout.

Required next steps:

1. Integrate the mount into the Nivasa tenant shell using its in-memory
   access-token provider and selected tenant/home context.
2. Supply and validate the complete locale, translation, config, theme and
   user context expected by native Lovelace components.
3. Add browser-level tests for first load, empty dashboard, card picker,
   card configuration, save, reload, undo/redo and tenant/home switching.
4. Test native cards against actual Nivasa entity shapes; unsupported cards
   and Home Assistant-only actions must fail clearly, not silently.
5. Add live state updates through a server-authorized stream; keep bounded
   polling as a documented fallback until then.
6. Keep unsupported HA-only panels and service actions unavailable.

The current environmental sensor profile is telemetry-only. This provider
must not expose switch/light/fan/cover commands until the corresponding
Nivasa capability command contract and firmware acknowledgement path exist.

## Status

The provider client, registry projection and native panel mount are committed
on the `nivasa/nivasa-adapter` feature branch. They have not yet been built
or browser-validated as a standalone tenant application. Do not describe the
Lovelace integration as complete until the host lifecycle and acceptance tests
above pass.


## Standalone tenant-shell bundle

The fork now exposes a dedicated `nivasa-lovelace` entrypoint at
`src/entrypoints/nivasa.ts`. It does not start the Home Assistant Core
application shell or its authentication flow. The modern production build emits
a stable `nivasa-lovelace.js` entry file; asynchronous dependencies remain
content-hashed and resolve beneath the same `/frontend_latest/` public path.

The Nivasa tenant host loads that entrypoint after its own authentication and
calls:

```ts
const client = window.NivasaLovelace.createClient({
  baseUrl: apiBaseUrl,
  tenantId,
  homeId,
  getAccessToken: () => currentAccessToken,
});
const mount = await window.NivasaLovelace.mount(container, {
  client,
  hass: presentationContext,
});
```

The host must unmount before changing tenant, home, or session. The access
token stays in the host's memory and is read on each API request. The host must
serve the complete `frontend_latest` output directory, not just the stable
entry file, because the Lovelace renderer loads lazy card/editor chunks.

This entrypoint is an integration seam, not evidence of a completed tenant
application integration. Locale/theme/presentation context, bundle delivery,
and browser acceptance remain host responsibilities and must be validated
before the dashboard is considered complete.
