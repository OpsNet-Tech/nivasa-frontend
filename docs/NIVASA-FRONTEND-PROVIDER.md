# Nivasa Frontend Provider

This repository is the Nivasa-maintained fork of Home Assistant Frontend.
The Nivasa provider is a transport boundary, not a Home Assistant Core fork.

## Current implementation

`src/nivasa/client.ts` implements the first REST provider slice against the
NivasaV2 compatibility routes:

| Operation | Nivasa endpoint | Permission enforced by API |
|---|---|---|
| Dashboard read | `GET /v1/lovelace/config` | `dashboard:view` |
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

## Host integration contract

The host application constructs one `NivasaClient` after authenticating the
user and selecting a home:

```ts
const client = new NivasaClient({
  baseUrl: import.meta.env.VITE_NIVASA_API_URL,
  homeId: selectedHome.id,
  getAccessToken: () => session.accessToken,
});
```

Do not read tokens from arbitrary query parameters, embed credentials in the
frontend build, or store bearer tokens in dashboard configuration.

## Remaining integration work

The REST client alone does not boot the Home Assistant application. The
upstream frontend expects a Home Assistant connection, initial config,
registries, translations, user context and WebSocket subscriptions. The next
adapter layer must provide the supported Lovelace runtime surface without
pretending Nivasa implements every Home Assistant Core API.

Required next steps:

1. Define a Nivasa-backed HomeAssistant facade and connection lifecycle.
2. Supply initial state, entity/device registry and supported service metadata.
3. Route Lovelace dashboard load/save/update events through this provider.
4. Wire Nivasa login and selected-home lifecycle from the host shell.
5. Add live state updates through a server-authorized stream; keep polling as
   a documented fallback until then.
6. Keep unsupported HA-only panels and service actions unavailable.
7. Add browser-level tests for login, home switching, card editing, save,
   reload, and cross-home isolation.

The current environmental sensor profile is telemetry-only. This provider
must not expose switch/light/fan/cover commands until the corresponding
Nivasa capability command contract and firmware acknowledgement path exist.


## Lovelace integration progress

The frontend's native Lovelace config helpers now use the Nivasa provider for dashboard load/save, skip HA resource API calls, and subscribe to dashboard changes by bounded REST polling. A read-only registry projection maps Nivasa state/entity responses into the entity and device record shapes used by Lovelace cards and selectors; it deliberately does not fabricate areas, floors, HA services, or actuator capabilities. The registry subscription refreshes the combined state/entity snapshot every five seconds.

This is still not a complete standalone application bootstrap. The upstream shell currently obtains Home Assistant auth and a Core WebSocket connection, then starts many Core-only subscriptions. A Nivasa host/bootstrap and constrained Home Assistant facade must be implemented before the app can render end-to-end without Home Assistant Core. Do not treat the provider client or registry projection as proof that the Lovelace dashboard is already operational.
