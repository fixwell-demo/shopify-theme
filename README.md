# Fixwell Shopify theme

[![CI](https://github.com/fixwell-demo/shopify-theme/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/fixwell-demo/shopify-theme/actions/workflows/ci.yml)

A custom Shopify theme (Liquid, Online Store 2.0) for the fictional Fixwell parts store.

Part of the **Fixwell demo lab** by Andrei Hurjui. Fixwell is a fictional company
and all data is made up.

## What is in here

- **Liquid** theme on Online Store 2.0: JSON templates, sections, section groups and theme blocks
- Theme settings and section settings for what a merchant would change
- A "Fictional company, demo data" notice and a `noindex` robots tag on every page
- **Theme Check** and structure tests in CI

Planned next: mega menu, custom product page, cart drawer, predictive search,
collection filters, and metafields and metaobjects for product specifications.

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
assets/      CSS, JavaScript and icons
blocks/      theme blocks, nestable inside sections
config/      theme settings schema and data
layout/      page wrappers (theme, password)
locales/     storefront and theme editor strings
sections/    sections and the header and footer section groups
snippets/    reusable Liquid fragments
templates/   JSON templates, one per page type
tests/       structure tests (Node test runner)
```

## Running it locally

Needs Node 22.12 or newer.

```sh
npm ci
npm run check    # Theme Check, then the tests
```

`npm run lint` runs Theme Check alone and fails on any offense; `npm test` runs
the tests alone.

To preview the theme you need a Shopify store (a development store is enough):

```sh
npm run dev -- --store your-store.myshopify.com
```

## Tests

- **Theme Check** with Shopify's recommended rules, failing on suggestions as well as errors.
- **Structure tests** (`tests/`): every JSON template, section group, config and
  locale file parses as strict JSON; templates only reference sections that exist;
  every section and block schema is valid; `config/settings_data.json` holds
  nothing private; every layout carries the demo notice and the robots tag.
- CI runs both, plus `npm audit`, on every pull request.

## Configuration

Settings come from environment variables. Copy `.env.example` to `.env` and fill it
in. No secret is stored in this repository.

## Base theme and licence

The theme started from Shopify's [Skeleton theme](https://github.com/Shopify/skeleton-theme)
at commit `a4f32d3`, the last version built on sections and JSON templates.
Shopify's licence for that code is kept in `LICENSE-skeleton-theme.md`.
Everything added here is under the MIT licence (`LICENSE`).
