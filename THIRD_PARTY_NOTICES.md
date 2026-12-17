# Third-party notices

ShiftSafe's own code is under the MIT licence (see `LICENSE`). It uses the following third-party work. Each item stays
under its own licence.

## Data

| Source | Use | Terms |
|---|---|---|
| [Open-Meteo](https://open-meteo.com/) Forecast API | Hourly weather | Data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Free API for non-commercial use (under 10,000 calls a day). Attribution: "Weather data by Open-Meteo.com". |
| [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api) Air Quality API | PM2.5, PM10, US AQI | Based on Copernicus Atmosphere Monitoring Service (CAMS) forecasts. Credit: Open-Meteo and CAMS / Copernicus. Copernicus data licence applies. |

Thresholds cite the India Meteorological Department (IMD) fog categories and the US EPA AQI categories. No data from
either body is redistributed.

## Fonts (bundled, self-hosted)

| Font | Package | Licence |
|---|---|---|
| Inter (variable) | `@fontsource-variable/inter` 5.x | SIL Open Font License 1.1 |
| Noto Sans Devanagari (variable) | `@fontsource-variable/noto-sans-devanagari` 5.x | SIL Open Font License 1.1 |

## Runtime packages (shipped in the web app or the Lambda bundles)

| Package | Licence |
|---|---|
| react, react-dom | MIT |
| @radix-ui/react-dialog and its @radix-ui dependencies | MIT |
| @visx/axis, @visx/group, @visx/scale, @visx/shape (and @visx/point, @visx/text) | MIT |
| d3-array, d3-scale, d3-shape, d3-path, d3-interpolate, d3-format, d3-time, d3-time-format, d3-color, internmap and related d3 modules | ISC |
| lucide-react | ISC |
| sonner | MIT |
| classnames, reduce-css-calc, react-remove-scroll and related helpers | MIT |
| robust-predicates | Unlicense |
| workbox (generated service worker, via vite-plugin-pwa) | MIT |
| @aws-sdk/client-dynamodb, @aws-sdk/lib-dynamodb and their @aws-sdk / @smithy / @aws-crypto dependencies | Apache-2.0 |
| tslib | 0BSD |

## Development tools (not shipped)

| Package | Licence |
|---|---|
| vite, @vitejs/plugin-react, vite-plugin-pwa | MIT |
| typescript | Apache-2.0 |
| vitest | MIT |
| @playwright/test | Apache-2.0 |
| esbuild, tsx, concurrently | MIT |
| @types/* | MIT |

The full licence texts are in each package under `node_modules/<package>/LICENSE`. To list every package and licence
in the production tree, run `npm ls --omit=dev --all`.
