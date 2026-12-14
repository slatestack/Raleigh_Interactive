# Config/Local (git-ignored)

Everything in this folder except this README and `*.example` files is ignored by git.

Put secrets here, never in `Config/Default*.ini`:

- `cesium_ion_token.txt` — optional. Only needed if you run editor scripts with
  `--token-file`. Normally you sign in from the Cesium panel and Cesium stores the
  token in `Content/CesiumSettings/` (also git-ignored).
- `google_maps_api_key.txt` — optional, only if you stream Google tiles directly
  instead of through Cesium ion.
