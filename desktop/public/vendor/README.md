# Vendored runtime assets

These assets are stored locally so playing does not require third-party CDNs.

- `dummy/`: ybot and four rifle animations from `lingo3d-dummy@1.0.1`, the same version used by the original game's URLs. npm tarball SHA-1: `d892e72094fc18691376dfd98a2f00831f7bf5f2`.
- `wasm/`: Draco decoder files from `lingo3d-wasm@1.0.0`, matching Lingo3D's default decoder URL. npm tarball SHA-1: `8562feb559f6aeb4157354aa9f0421f5022a2033`.

Both npm packages declare MIT licensing. The Draco decoder retains its upstream licensing header. Game map, weapon and environment assets are copied unchanged from `games/game/public`; their original provenance is unchanged by this migration.
