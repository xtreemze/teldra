# Compatibility corpus

Small synthetic documents that pin how Teldra reacts to project data written by other format versions. They are derived from the golden-home twin and carry no real user data.

- `legacy-twin-0.0.1.json`: a twin in a hypothetical pre-0.1.0 shape (`building.references` instead of `building.refs`). No such release was published; the document exists so the migration harness and its identity-preservation invariant are exercised before a real format change lands. The current registry has no 0.0.1 step and must reject it with a typed error rather than guess.
- `future-twin-9.0.0.json`: a twin from a newer writer with an unknown capability. It must be refused with a typed `ProjectFormatError` and never be partially loaded or rewritten.

When a real format bump ships, add the previous version's twin and project manifest here, register the migration, and extend `packages/project-format/test/compat-corpus.test.ts`.
