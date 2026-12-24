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
- **Metafields and metaobjects**: the specification table reads typed product metafields; a fitting
  guide is a metaobject referenced from the product, with its own page through a metaobject
  template; an FAQ section lists metaobjects of one type
- A **fictional parts catalogue** (`data/catalog.json`) and a seed script that writes it to a
  development store through the Admin GraphQL API and puts the store back to it on every run
- Theme settings and section settings for what a merchant would change
- A "Fictional company, demo data" notice and a `noindex` robots tag on every page
- **Theme Check**, unit tests and browser tests in CI

Every feature works from the keyboard, on a 375 px wide phone, and falls back to plain
links and form posts when JavaScript is off.

## Demonstrated features

| Feature | Status |
|---|---|
| Custom Online Store 2.0 theme in Liquid | live |
| Mega menu section driven by navigation and blocks | live |
| Custom product page with variants, specifications and reviews slot | live |
| Metafields and metaobjects rendered in the theme | live |

`showcase.yml` lists each feature with its live address, how to try it, and where
its source and tests are.

The demo runs on a Shopify development store, `https://fixwell-demo.myshopify.com`.
Development stores are always behind a storefront password, which is not kept in this
repository.

## Layout

```
assets/      CSS and JavaScript: one custom element per component, pure logic in its own module
blocks/      theme blocks, nestable inside sections
config/      theme settings schema and data
data/        the fictional catalogue and its generated product images (not part of the theme)
layout/      page wrappers (theme, password)
locales/     storefront and theme editor strings
scripts/     the store seed and the image generator (not part of the theme)
sections/    sections and the header and footer section groups
snippets/    reusable Liquid fragments
templates/   JSON templates, one per page type, and the metaobject template for guides
tests/       unit and structure tests (Node test runner); Playwright tests in tests/browser (fixtures)
             and tests/smoke (a real store)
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

## Catalogue and store seed

`data/catalog.json` holds the metafield and metaobject definitions, 14 fictional parts with
their variants and specifications, fitting guides, FAQ entries, collections and menus.

```sh
npm run seed                      # dry run: validates the catalogue and prints the plan
npm run seed -- --apply           # writes it to the store named in SHOPIFY_FLAG_STORE
npm run seed -- --apply --prune   # also deletes products, collections, guides, FAQ entries and menu items not in the catalogue
npm run images                    # regenerates the product tiles in data/images
```

For a run from your own machine, add `--via-cli` to `--apply`: operations then go through
`shopify store execute` with the authorisation saved by `npx shopify store auth`, so only
`SHOPIFY_FLAG_STORE` is needed (leave the token and client variables unset).

Without it, `--apply` needs an Admin API token, or the client ID and secret of an app, in
the environment; `.env.example` lists the variables and the scopes. Every operation is
create-or-update by handle, so running it again converges on the catalogue. A scheduled
workflow runs it nightly once a store is configured.

## Tests

- **Theme Check** with Shopify's recommended rules, failing on suggestions as well as errors.
- **Unit tests** (`tests/*.test.mjs`): the logic behind each component (cart requests and
  errors, variant and filter URLs, search query handling, menu keyboard movement) as pure
  modules with no DOM.
- **Seed tests** (`tests/seed`): the catalogue is valid and fictional; each Admin GraphQL
  operation is built as expected; the client maps errors, retries when throttled and never puts a
  secret in a message; a full run against a fake store creates nothing twice and prunes only
  what is not in the catalogue. No test calls Shopify.
- **Contract test**: the metafield keys and metaobject fields the Liquid reads are exactly the
  ones the catalogue defines.
- **Structure tests**: every JSON template, section group, config and locale file parses as
  strict JSON; templates only reference sections that exist; every section and block schema is
  valid; `config/settings_data.json` holds nothing private; every layout carries the demo
  notice and the robots tag.
- **Browser tests** (`tests/browser`, Playwright, desktop and 375 px phone): the theme's real
  CSS and JavaScript run against HTML fixtures that mirror what the Liquid renders, with
  Shopify's endpoints mocked. A contract test fails when a fixture uses a custom element or
  `data-` hook that its Liquid source does not have. These tests do not render Liquid; that
  is what the smoke test against a store is for.
- **Smoke test** (`tests/smoke`, Playwright, desktop and 375 px phone): home page, collection
  filters, menu, variant change, add to cart, search and fitting guide on a real store, with names
  and prices taken from the catalogue. It only runs once a store is configured; until then every
  test is skipped.
- CI runs everything but the smoke test, plus `npm audit`, on every pull request.

## Deploy and smoke test

The deploy workflow (`.github/workflows/deploy.yml`) runs when theme files change on `main`,
or by hand. It runs Theme Check, pushes the theme to the store's published theme and runs the
smoke test against the store. The repository is the source of truth: a deploy overwrites
changes made in the theme editor, `config/settings_data.json` and the JSON templates included.
It is skipped until these are set:

- repository variable `SHOPIFY_FLAG_STORE` (the full `.myshopify.com` domain)
- secret `SHOPIFY_CLI_THEME_TOKEN` (a Theme Access password)
- secret `STOREFRONT_PASSWORD`

To run the smoke test locally, against a seeded store:

```sh
export SMOKE_BASE_URL=https://your-store.myshopify.com
export STOREFRONT_PASSWORD=...
npm run test:smoke
```

## Configuration

Settings come from environment variables. Copy `.env.example` to `.env` and fill it
in. No secret is stored in this repository.

## Base theme and licence

The theme started from Shopify's [Skeleton theme](https://github.com/Shopify/skeleton-theme)
at commit `a4f32d3`, the last version built on sections and JSON templates.
Shopify's licence for that code is kept in `LICENSE-skeleton-theme.md`.
Everything added here is under the MIT licence (`LICENSE`).
