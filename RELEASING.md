# Releasing the packages

Versions are calendar versions, `YEAR.MONTH.N`: `2026.12.0` is the first release of December 2026, `2026.12.1`
the next one that month, `2027.1.0` the first of January 2027 (no leading zero, so npm accepts it as a version).
Every package moves together and depends on the exact same version of the others.

1. Set the new version in each `packages/*/package.json` and `services/*/package.json`, and in the `@tunako/*`
   dependencies between them. Run `npm install` to refresh `package-lock.json`.
2. Merge to `main` once CI is green.
3. Tag that commit and push the tag:

   ```sh
   git tag v2026.12.1
   git push origin v2026.12.1
   ```

The `Publish` workflow (`.github/workflows/publish.yml`) then installs, builds and runs
`npm publish --provenance --access public --workspaces`, which publishes every package under `packages/`
to npm with a provenance statement. It does not rerun the tests: tag a commit whose CI passed. A version
already on npm cannot be published again, so a failed release is fixed by a new version. Workspaces marked
`"private": true` (the services) are skipped.

## One-time setup (the owner)

- The npm organisation `tunako` exists.
- On npmjs.com, create an automation access token that may publish to `@tunako`.
- In the GitHub repository, Settings, Secrets and variables, Actions, add it as the secret `NPM_TOKEN`.

Nothing else is needed: the workflow gets `id-token: write` for the provenance statement. Never commit a token.
