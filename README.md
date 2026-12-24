# Fixwell Shopify theme

[![CI](https://github.com/fixwell-demo/shopify-theme/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/fixwell-demo/shopify-theme/actions/workflows/ci.yml)

A custom Shopify theme (Liquid, Online Store 2.0) for the fictional Fixwell parts store.

Part of the **Fixwell demo lab** by Andrei Hurjui. Fixwell is a fictional company
and all data is made up.

## What is in here

- **Liquid** theme on Online Store 2.0: JSON templates, sections, section groups, theme blocks and app blocks
- **Mega menu**: three levels from the store's navigation, promo cards from section blocks, a drawer on phones
- **Product page** built from reorderable blocks: variant picker on option values and the Section Rendering API,
  specification table from metafields, sticky add to cart, an app block slot for reviews
- **Cart drawer** and product form on the Cart Ajax API with bundled section rendering; a cart page that works without JavaScript
- **Predictive search** as an ARIA combobox, and a search results page
- **Collection page** with storefront filtering, sorting, removable filter chips and a filter drawer on phones
- Theme settings and section settings for what a merchant would change
- A "Fictional company, demo data" notice and a `noindex` robots tag on every page
- **Theme Check**, unit tests and browser tests in CI

Every feature works from the keyboard, on a 375 px wide phone, and falls back to plain
links and form posts when JavaScript is off.

Planned next: metafield and metaobject definitions with a fictional parts catalogue,
and a smoke test against a development store.

## Demonstrated features

| Feature | Status |
|---|---|
| Custom Online Store 2.0 theme in Liquid | planned |
| Mega menu section driven by navigation and blocks | planned |
| Custom product page with variants, specifications and reviews slot | planned |
| Metafields and metaobjects rendered in the theme | planned |

`showcase.yml` lists each feature with its live address, how to try it, and where
its source and tests are.

## Layout

```
assets/      CSS and JavaScript: one custom element per component, pure logic in its own module
blocks/      theme blocks, nestable inside sections
config/      theme settings schema and data
layout/      page wrappers (theme, password)
locales/     storefront and theme editor strings
sections/    sections and the header and footer section groups
snippets/    reusable Liquid fragments
templates/   JSON templates, one per page type
tests/       unit and structure tests (Node test runner); browser tests in tests/browser (Playwright)
```

## Running it locally

Needs Node 22.12 or newer.

```sh
npm ci
npx playwright install chromium   # once
npm run check                     # Theme Check, unit tests, browser tests
```

`npm run lint` runs Theme Check alone and fails on any offense, `npm test` the
unit and structure tests, `npm run test:browser` the browser tests.

To preview the theme you need a Shopify store (a development store is enough):

```sh
npm run dev -- --store your-store.myshopify.com
```

## Tests

- **Theme Check** with Shopify's recommended rules, failing on suggestions as well as errors.
- **Unit tests** (`tests/*.test.mjs`): the logic behind each component (cart requests and
  errors, variant and filter URLs, search query handling, menu keyboard movement) as pure
  modules with no DOM.
- **Structure tests**: every JSON template, section group, config and locale file parses as
  strict JSON; templates only reference sections that exist; every section and block schema is
  valid; `config/settings_data.json` holds nothing private; every layout carries the demo
  notice and the robots tag.
- **Browser tests** (`tests/browser`, Playwright, desktop and 375 px phone): the theme's real
  CSS and JavaScript run against HTML fixtures that mirror what the Liquid renders, with
  Shopify's endpoints mocked. A contract test fails when a fixture uses a custom element or
  `data-` hook that its Liquid source does not have. These tests do not render Liquid; that
  is what the smoke test against a store is for.
- CI runs all of the above, plus `npm audit`, on every pull request.

## Configuration

Settings come from environment variables. Copy `.env.example` to `.env` and fill it
in. No secret is stored in this repository.

## Base theme and licence

The theme started from Shopify's [Skeleton theme](https://github.com/Shopify/skeleton-theme)
at commit `a4f32d3`, the last version built on sections and JSON templates.
Shopify's licence for that code is kept in `LICENSE-skeleton-theme.md`.
Everything added here is under the MIT licence (`LICENSE`).
