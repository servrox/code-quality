# README artwork and upstream marks

The files in `logos/` identify tools used with `@servrox/code-quality`. They are original upstream artwork, downloaded on 2026-12-03 and retained without changes to their shapes, colors, text, backgrounds or SVG markup. Local filenames differ from upstream filenames where needed. Display sizing belongs in the README markup and must preserve the original proportions.

License text uses LF line endings with its wording unchanged. These third-party files retain the licenses and trademark conditions below. They are not relicensed under this repository's Apache-2.0 license. Project banners outside `logos/` are separate from these upstream marks.

The existing `code-quality-banner.svg` remains the package artwork. The new `agent-skills-banner.svg` and `agent-skills-banner-compact.svg` are original SVG illustrations under this repository's Apache-2.0 license. The compact variant is selected for narrow viewports; both use a self-contained dark background for consistent contrast in either theme. The README wraps them in a link to the Agent Skills repository and provides a text link to the specific skill below.

## Sources and display sizes

| Local file | Original source | Original dimensions | Display guidance |
| --- | --- | --- | --- |
| [`ultracite-light.svg`](logos/ultracite-light.svg) | [Ultracite `favicon.svg`](https://github.com/haydenbleasel/ultracite/blob/f20c7465f610bd6eaa1cc77451ac34ef6ad2d61c/apps/docs/public/favicon.svg) | 32 × 32 | Black mark for a light background. |
| [`ultracite-dark.svg`](logos/ultracite-dark.svg) | [Ultracite `favicon-dark.svg`](https://github.com/haydenbleasel/ultracite/blob/f20c7465f610bd6eaa1cc77451ac34ef6ad2d61c/apps/docs/public/favicon-dark.svg) | 32 × 32 | White mark for a dark background; select with `<picture>`. |
| [`knip.svg`](logos/knip.svg) | [Knip `logo.svg`](https://github.com/webpro-nl/knip/blob/2e9ee8c63c3d3b66801bdff9ee65e3fcc805d8f9/packages/docs/public/logo.svg) | ViewBox 425 × 425 | Orange square with white scissors; suitable on light and dark backgrounds. Upstream `favicon.svg` contains the same bytes. |
| [`jscpd.svg`](logos/jscpd.svg) | [jscpd `logo-small-box.svg`](https://github.com/kucherenko/jscpd/blob/45390947bd3c77ed2c0a9a5863852197505a6821/assets/logo-small-box.svg) | 204 × 85 | Colored wordmark with a small gray subtitle. Preserve its wide proportions; 96 × 40 is proportional. Uses the original system monospace font fallback. |
| [`dependency-cruiser.svg`](logos/dependency-cruiser.svg) | [Dependency Cruiser SVG](https://github.com/sverweij/dependency-cruiser/blob/4a364f63fcb23cf85e6412f280b65a1a668d4343/doc/assets/ZKH-Dependency-recolored-320.svg) | ViewBox 320 × 103; 320pt × 103pt | Original black line art on a transparent background. Use on a light background. |
| [`dependency-cruiser.png`](logos/dependency-cruiser.png) | [Dependency Cruiser PNG](https://github.com/sverweij/dependency-cruiser/blob/4a364f63fcb23cf85e6412f280b65a1a668d4343/doc/assets/ZKH-Dependency-recolored-160.png) | 160 × 52 | The upstream README uses this original raster variant. Its supplied opaque white background keeps the black artwork visible in either theme. |
| [`typescript.svg`](logos/typescript.svg) | [TypeScript `ts-logo-128.svg`](https://github.com/microsoft/TypeScript-Website/blob/bfee36f956e2f15cc48b5a10516dfd857a1607ba/packages/typescriptlang-org/static/branding/ts-logo-128.svg) | 128 × 128 | Official blue primary mark with white letters; suitable on light and dark backgrounds. |
| [`nodejs.svg`](logos/nodejs.svg) | [Node.js® `nodejsHex.svg`](https://github.com/nodejs/nodejs.org/blob/19b8d5fd0e565740846e906f3eb5fd75ed421ecd/apps/site/public/static/logos/nodejsHex.svg) | 200 × 200 viewport; viewBox 44 × 50 | Official green hexagon with its original aspect handling; suitable on light and dark backgrounds. Link to the Node.js home page. |

Keep the marks visually secondary to this package's name and banner. The README uses a centered, wrapping strip with 32-pixel-high marks, proportional widths and spaced, separate links. Project names live in each image's alternative text and each link's native title tooltip; visible labels and separator dots are omitted. The tool table supplies readable names and purposes below the strip, including for readers without hover input. Do not recolor a logo to match this repository's palette, stretch it into a square, add effects, combine it with the package mark or remove part of the artwork.

## Attribution and licenses

### Ultracite

Copyright (c) 2022 — Present Hayden Bleasel. The original marks are distributed in the official Ultracite repository under its [MIT license](logos/LICENSE-ultracite.txt). The complete upstream notice is retained locally from the [same source revision](https://github.com/haydenbleasel/ultracite/blob/f20c7465f610bd6eaa1cc77451ac34ef6ad2d61c/license.md). Link the mark to [Ultracite](https://www.ultracite.ai/).

### Knip

Copyright 2022–2026 Lars Kappert. The original mark is distributed in the official Knip repository under its [ISC license](logos/LICENSE-knip.txt), retained from the [same source revision](https://github.com/webpro-nl/knip/blob/2e9ee8c63c3d3b66801bdff9ee65e3fcc805d8f9/LICENSE). Link the mark to [Knip](https://knip.dev/).

### jscpd

Copyright (c) 2013–2024 Andrey Kucherenko. The original wordmark is distributed in the official jscpd repository under its [MIT license](logos/LICENSE-jscpd.txt), retained from the [same source revision](https://github.com/kucherenko/jscpd/blob/45390947bd3c77ed2c0a9a5863852197505a6821/LICENSE). Link the mark to [jscpd](https://github.com/kucherenko/jscpd).

### Dependency Cruiser

Copyright (c) 2016–2026 Sander Verweij. The original header artwork is distributed in the official Dependency Cruiser repository under its [MIT license](logos/LICENSE-dependency-cruiser.txt), retained from the [same source revision](https://github.com/sverweij/dependency-cruiser/blob/4a364f63fcb23cf85e6412f280b65a1a668d4343/LICENSE). Its use as the project header is visible in the [upstream README](https://github.com/sverweij/dependency-cruiser/blob/4a364f63fcb23cf85e6412f280b65a1a668d4343/README.md). Link the artwork to [Dependency Cruiser](https://github.com/sverweij/dependency-cruiser).

### TypeScript

TypeScript artwork is by Microsoft and contributors. The TypeScript website repository licenses its documentation and other content under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/); its full [upstream license](logos/LICENSE-typescript.txt) is retained. The [repository's licensing notice](https://github.com/microsoft/TypeScript-Website/blob/bfee36f956e2f15cc48b5a10516dfd857a1607ba/README.md) distinguishes this content license from the code license and reserves trademark rights. The logo has not been modified.

Follow the separate [TypeScript branding guidance](https://www.typescriptlang.org/branding/): use the blue primary mark with white letters, retain its shape, identify TypeScript rather than this package, and do not imply Microsoft's endorsement or incorporate the mark into the package logo. Link it to [TypeScript](https://www.typescriptlang.org/).

### Node.js

Copyright Node.js Website WG contributors. The source website's [MIT license](logos/LICENSE-nodejs.txt) is retained from the [same source revision](https://github.com/nodejs/nodejs.org/blob/19b8d5fd0e565740846e906f3eb5fd75ed421ecd/LICENSE). This copyright license does not replace trademark conditions.

Node.js® is a trademark of the OpenJS Foundation. The [official branding page](https://nodejs.org/en/about/branding/) supplies this hexagon mark. The [OpenJS Foundation trademark policy](https://trademark-policy.openjsf.org/) permits use of official logos as links to the relevant project's home page. Use the original artwork as a link to [Node.js](https://nodejs.org/), preserve its colors and proportions, retain the registered-mark notice on the first prominent reference, and keep it secondary to this package's identity. Its appearance identifies the runtime and does not imply affiliation with or endorsement by the OpenJS Foundation.

## Oxc uses a text link

The README identifies [Oxc](https://oxc.rs/) through its Oxlint/Oxfmt links in the tool table. The icon strip contains only the original artwork listed above. No Oxc artwork is included in `logos/`.

Oxc's software license and its branding license differ. The official [branding repository license](https://github.com/oxc-project/oxc-assets/blob/6d32583994a5a4023c9e975d5d81ce19ba70c438/LICENSE) uses CC BY-NC-SA 4.0 and adds a trademark notice restricting commercial and promotional use without explicit permission, while permitting non-commercial community use. The scope of that exception for redistribution in a package's promotional README was not established. A descriptive link avoids assuming that Oxc's MIT code license covers its logos.

## Updating these files

Fetch replacements from the official repositories or branding pages above, review their current license and trademark guidance, and update the source revision and retained notices together. Keep the upstream bytes unchanged. Check the README in both themes and preserve proportional sizing, readable labels and working project links.
