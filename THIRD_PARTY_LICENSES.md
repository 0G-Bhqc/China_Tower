# Third-Party Licenses & Asset Provenance

The repository [LICENSE](LICENSE) (MIT) applies **only** to original source code, build scripts, and documentation authored in this project. It does **not** grant redistribution or commercial licensing rights for third-party 3D models, textures, HDRIs, or bundled libraries listed below.

## Bundled In-Repository Assets & Vendor Libraries

| Path | Upstream Source / Component | License | Notes |
|---|---|---|---|
| `public/assets/hdri/lakeside_dawn.hdr` | [Poly Haven](https://polyhaven.com/) | CC0 1.0 | Equirectangular environment map for IBL and optional backdrop. |
| `public/assets/hdri/shanghai_riverside.hdr` | [Poly Haven](https://polyhaven.com/) | CC0 1.0 | Equirectangular environment map for IBL and optional backdrop. |
| `public/assets/hdri/qwantani_dusk_2_puresky.hdr` | [Poly Haven](https://polyhaven.com/) | CC0 1.0 | Equirectangular environment map for IBL and optional backdrop. |
| `public/assets/draco/*` | [Google Draco](https://github.com/google/draco) | Apache-2.0 | Runtime GLTF geometry decoder. |
| `src/vendor/meshopt_simplifier.module.js` | [meshoptimizer](https://github.com/zeux/meshoptimizer) v0.22 | MIT | Runtime mesh simplification module. |
| `public/assets/tengwang-roof-tiles*.png` | Project texture derivatives | Unknown / unverified | Confirm source terms before commercial redistribution. |

## Release `assets-v1` Runtime GLB Provenance

Large runtime GLBs are distributed via GitHub Release `assets-v1` for integrity-checked demo playback only. SHA-256 values and upstream source identifiers are recorded from `public/assets/pavilion-assets.manifest.json`.

| Asset / Pavilion | Upstream Source / ID | Source SHA-256 | Runtime Tiers (SHA-256) | Redistribution Status |
|---|---|---|---|---|
| `assets/bird/stork.glb` | Three.js examples / Mirada (`Stork.glb`) | Not recorded in manifest | Release `assets-v1` pack | MIT (verify upstream media terms before commercial redistribution). |
| `assets/scene-pack/huanghe-environment.glb` | Derived environment pack | Not recorded in manifest | Release `assets-v1` pack | **Unverified.** Confirm upstream source terms before commercial redistribution. |
| 岳阳楼 (`yueyang`) | `3d66.com_22732580.max` | `29312a494e1da917f30d18b4f5e7e199ffdee52eb77d331b514be47fc2b5dcf4` | `lod0`: `cf49502df431b7e40bc34d62576e938f0a9ba756aabb984f82e923fe20a18884`<br>`lod1`: `0688c32e93e1b0d90ac1de12de8494531de051a91966fa54f32a3f7669a74eb3`<br>`lod2`: `4a8822b924ed34211dd3f88f3912a684731d8b5a60dcc6f94ea6c235889204c6` | **Non-commercial / unverified.** Obtain explicit rights from the copyright holder before commercial reuse or redistribution. |
| 黄鹤楼 (`huanghe`) | `3d66.com_20515822.max` | `a9010b69742c44a4c71a315c75eb5b713672753c14764c83ff4c8de2731a0664` | `lod0`: `78772bc6ca1e47c1fd7622ccfbb9d3952958c4a446c905f3ba9fc5d9aa8e5aeb`<br>`lod1`: `9042a09da4852cbe55a417e306a98e04bc7daebf1d749df0a70a17df3e6c7000`<br>`lod2`: `5113e7706b92439b7abd1db2a099ee1bf1c263d5842a73d57a415b3c032c66d5` | **Non-commercial / unverified.** Obtain explicit rights from the copyright holder before commercial reuse or redistribution. |
| 滕王阁 (`tengwang`, semantic tiers) | `3d66.com_13009910.max` | `4885ccf621a4cd32c5bf6fa51bce19d0d1cda1039a191675cd3722ad6ae1a506` | `lod1`: `33bd352f3a7847b284a594d43e65bc3ef94afd9a76f2adeeaf4d9cd9d290c184`<br>`lod2`: `8c4ca0a3c6f252d5f01bfd77d1ebf2488f26da4859164bb683ddbe8202747a51` | **Non-commercial / unverified.** Obtain explicit rights from the copyright holder before commercial reuse or redistribution. |
| 滕王阁 (`tengwang`, web master) | `3d66.com_22753718.max` (derivative of `tengwang-22753718.glb`) | Not recorded in manifest | `lod0` (`tengwang-master-web.glb`): `57b60014ca133cf338d383a334fe83ddd0f8f4cae502d826d3fc58e07f015aac` | **Non-commercial / unverified.** Obtain explicit rights from the copyright holder before commercial reuse or redistribution. |

## Rights Notice

- **MIT covers code and documentation only.** It does **not** grant commercial redistribution rights for any `3d66.com`-derived model or unverified third-party texture.
- If you are a copyright holder requesting takedown or updated attribution, open an issue or contact the maintainer through the repository's security/reporting channel.
