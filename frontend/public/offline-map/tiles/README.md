# Offline raster tile package

Place a prepared **OpenStreetMap-derived** XYZ raster tile package in this folder, preserving the `{z}/{x}/{y}.png` directory structure. For example, a tile at zoom `z`, column `x`, row `y` is served from `tiles/z/x/y.png`.

No map tiles are bundled with this project. Create or obtain an offline extract for the deployment's actual operating region from a source that permits offline packaging, or render tiles yourself from OpenStreetMap data. OpenStreetMap data is licensed under ODbL 1.0. Preserve visible `© OpenStreetMap contributors` attribution and the license notice; also include any additional source credits required by the tile renderer/provider. Record source, extract date, license, geographic bounds, and zoom range in the deployment record. Add any required extra attribution to `../config.json` before deployment.

Do **not** bulk-download tiles from `tile.openstreetmap.org` or use that public tile service for offline packaging. The OSM Foundation's standard tile service prohibits bulk downloading and offline use. The app defaults to local tiles. Its optional “Preview online OSM” switch is for ordinary interactive viewing only; it uses the standard HTTPS URL and requires internet. See the [OSMF tile usage policy](https://operations.osmfoundation.org/policies/tiles/) and [OSM copyright and license](https://www.openstreetmap.org/copyright).

Facility points are a separate GeoJSON import in the Incident Map page and must include a stable feature ID, name, supported facility type, coordinates, source name, attribution, and source date. Validate the authority, currency, coordinate reference system (WGS84 longitude/latitude), and use permissions of the selected facility dataset.
