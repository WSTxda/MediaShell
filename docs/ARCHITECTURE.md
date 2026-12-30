# Architecture

MediaShell is organized around process boundaries and resource ownership. This document describes the durable structure of the project, not individual feature behavior. Development conventions belong in [Development](DEVELOPMENT.md), and contribution requirements belong in [Contributing](../CONTRIBUTING.md).

## Repository boundaries

| Path                 | Responsibility                                                                  |
| -------------------- | ------------------------------------------------------------------------------- |
| `src/extension.js`   | GNOME Shell entrypoint.                                                         |
| `src/prefs.js`       | Preferences entrypoint.                                                         |
| `src/shared/`        | Toolkit-independent contracts and pure helpers shared by Shell and Preferences. |
| `src/shell/`         | GNOME Shell runtime, MPRIS, media capabilities, integrations, and Shell UI.     |
| `src/prefs/`         | GTK4/Libadwaita preferences UI and controllers.                                 |
| `src/metadata.json`  | GNOME Shell extension metadata.                                                 |
| `assets/`            | Schemas, D-Bus definitions, resources, translations, and bundled assets.        |
| `scripts/`, `tests/` | Development, validation, packaging, and behavioral/contract checks.             |

`src/shared/` does not import Shell, GTK, Libadwaita, or other process-specific APIs. Shell and Preferences do not import each other; GSettings, compiled resources, and shared contracts are their common boundary.

## Lifecycle and ownership

`extension.js` creates one `ExtensionController` for an enabled extension lifecycle. The controller composes extension-owned resources and the Shell runtime; it does not become the owner of domain behavior that belongs below it.

The component that creates a signal connection, GLib source, cancellable, asynchronous generation, actor, cache, or private API override owns its cleanup. Work that can finish after its owner is replaced must be cancelled or rejected as stale.

The canonical media runtime survives session-profile changes such as lock/unlock while user-facing Shell integrations are reconciled for the active profile.

## Shell media runtime

`MediaRuntime` is the capability boundary shared by Shell consumers. It composes MPRIS discovery and selection with playback, artwork, desktop identity, and application actions so UI surfaces do not create their own protocol or media services.

```mermaid
flowchart TB
    Shell["GNOME Shell"]
    Controller["ExtensionController"]
    MPRIS["MPRIS / D-Bus"]
    Runtime["MediaRuntime"]
    Input["InputActionDispatcher"]
    Indicator["MediaShellIndicator"]
    Popup["Popup"]
    TopBar["Top Bar"]
    Audio["Audio output"]
    Native["Native controls"]
    OSD["OSD"]
    Private["Private GNOME APIs"]

    Shell --> Controller
    MPRIS --> Runtime

    Controller --> Runtime
    Controller --> Input
    Controller --> Indicator
    Controller --> Audio
    Controller --> Native
    Controller --> OSD

    Input --> Runtime
    Input --> Audio
    Runtime --> Indicator
    Runtime --> Native
    Runtime --> OSD

    Indicator --> Popup
    Indicator --> TopBar
    Indicator -. pointer actions .-> Input

    Native --> Private
    OSD --> Private
```

The flow shows the durable ownership and integration boundaries inside the extension. `MediaRuntime` contains the MPRIS, playback, artwork, identity, and application capabilities used by Shell consumers. Native controls use the private GNOME boundary for Hide and Enhance; OSD and Panel Menu use their own private adapters. The diagram omits individual source files so internal moves do not require updates.

A capability may depend on another capability, but presentation code must not become authoritative for media state.

## Sources of truth

| Question                     | Authority                                                 |
| ---------------------------- | --------------------------------------------------------- |
| Does a player exist?         | Ownership of its `org.mpris.MediaPlayer2.*` D-Bus name.   |
| What can it do right now?    | Its declared capabilities and confirmed properties.       |
| What is playing?             | MPRIS metadata, normalized once at the protocol boundary. |
| Which application is it?     | Desktop identity, resolved conservatively.                |
| What did the user configure? | The GSettings schema.                                     |

## MPRIS and D-Bus

Ownership of `org.mpris.MediaPlayer2.*` names on the session bus is authoritative for player lifetime. `MprisPlayer` owns the proxies and confirmed state of one endpoint; the registry owns endpoint discovery, lifetime, filtering, and active-player selection.

MPRIS metadata is normalized at the protocol boundary into the canonical Track representation used downstream. Capabilities and confirmed endpoint properties determine whether controls are available. Desktop application or browser/PWA identity may improve presentation and application actions, but it never replaces D-Bus ownership as the source of player lifetime.

Playback position uses confirmed MPRIS state and monotonic time rather than an independent polling clock in each surface. Discontinuities are reconciled from the endpoint before projected state is exposed again.

## Media capabilities

Playback commands use the shared playback capability rather than calling MPRIS proxies from surfaces. This keeps command semantics and operation results consistent across Popup, Top Bar, shortcuts, and other consumers.

Artwork acquisition and persistent caching are shared capabilities. Surface artwork components own only presentation state, request generations, geometry, and actor lifecycle.

Desktop identity resolves an MPRIS endpoint to installed application identity for presentation and application actions. Resolution prefers exact structural evidence and stays conservative when the endpoint cannot be mapped. Window and application actions may use further context to reach the player, but that context never establishes identity or player lifetime.

## Shell UI

Popup and Top Bar consume the same media runtime but own separate actor trees, geometry, visibility, interaction, reconciliation, and teardown. Shared domain decisions and stateless primitives may be reused; actors and lifecycle are shared only when their complete ownership contract is the same.

Transient feedback uses the native GNOME OSD integration. Feature code supplies presentation data while GNOME-specific compatibility stays behind the integration boundary.

## Settings and Preferences

GSettings is the persisted contract between Shell and Preferences. Shared settings definitions describe stable keys and values; Shell and Preferences use process-specific owners to consume them.

Preferences uses GTK4/Libadwaita and GtkBuilder resources. Schema keys, resource paths, GtkBuilder IDs, custom `GTypeName` values, CSS classes, and other declarative identifiers are compatibility-sensitive contracts and require deliberate migration when changed.

## Private GNOME Shell APIs

Private Shell access is isolated under `src/shell/private/gnome/` and reached through public MediaShell integration boundaries. Private integrations must be capability-checked, reversible, and fail safely when a supported Shell version does not provide the expected internal contract.

`NativeControlsIntegration` selects the private native-controls adapter for the active session profile, including the lock screen. Hiding and enhancing GNOME's native controls are separate paths, each owning the bindings it creates.

> [!WARNING]
> Private GNOME Shell APIs are compatibility hotspots. Static checks can verify the boundary and contracts, but they cannot prove the internal Shell objects still behave as expected on every supported GNOME version; affected versions require live validation when available.

Private API details must not leak into MPRIS, shared media capabilities, or general surface ownership.

## Stable contracts

Changes to these areas require explicit compatibility analysis:

- extension UUID, metadata, supported GNOME versions, and package layout;
- GSettings keys, types, ranges, defaults, and persisted enum/action values;
- MPRIS/D-Bus interface names and protocol values;
- resource paths, GtkBuilder IDs/classes, CSS classes, and `GTypeName` strings.

## References

- [MPRIS specification](https://specifications.freedesktop.org/mpris/latest/)
- [GNOME Shell extension development](https://gjs.guide/extensions/)
- [GNOME extension review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html)
- [GNOME extension best practices](https://gjs.guide/extensions/review-guidelines/best-practices.html)
