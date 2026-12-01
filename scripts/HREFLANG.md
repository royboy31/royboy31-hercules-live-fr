# Verified international equivalents

The four site repositories carry identical `src/data/hreflang-groups.json` files.
Each group contains only verified canonical URLs, keyed by de, en, fr and nl.
Missing translations are omitted. Pages outside these groups emit no alternates.
Never infer translated slugs or match pages by sitemap position.

The initial mapping was checked on 1 December 2026 against all four sitemaps,
WooCommerce product identities and article content/image evidence. The source
inventory and per-group evidence are in the shared Buzz workspace:
`RESEARCH/hercules-hreflang-2026-12-01/`.

Before a catalogue/content release, check new, removed and renamed pages against
the mapping. Refresh the same groups in all four repositories, independently check
status, canonical, robots and equivalent content, then run `npm test` and the full
build in each repository. Check the rendered reciprocal alternate sets before a
coordinated release. A new page without a verified equivalent remains unlinked,
not linked to a foreign homepage or a guessed path. Cross-site deployments need
to be coordinated so each counterpart receives the same mapping revision.

The engine rejects conflicting membership and malformed/domain-mismatched URLs.
It cannot establish that two pages describe the same item. That review belongs
in the mapping evidence. Existing historical indexing records are not changed
by this configuration.
