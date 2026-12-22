# Courses are files in the repository, compiled to bundles at build time

Courses live in `courses/` as YAML, Markdown and source files, reviewed in pull requests. The content CLI validates them with Effect Schema, verifies them by compiling and running author code (every solution passes its checks, every starter fails one), and compiles each course into a bundle. The image build writes the bundles; the server decodes them with the same schemas at boot and refuses to start if one fails. Content is never stored or edited in the database.

We chose this over a database with an authoring UI because courses are code-heavy, need review and CI like code, and change with the platform. We chose bundles over loading the source files at boot so the runtime image carries no YAML or Markdown parser, no SVG sanitizer and no course sources, and so what runs is exactly what the build validated.

## Consequences

- Publishing content means a release. That is intended.
- Progress cannot join against content in SQL; it is keyed by course id and step id and derived in code (ADR 0005).
- Licence compliance lives in the content too: each lesson's attribution data, the upstream headers and change notices on adapted code, and the original marker on new code. The content CLI fails the build when any of it is missing, and checks attribution against the pinned upstream commit.
