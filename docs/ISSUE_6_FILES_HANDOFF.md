# Issue #6 · Private attendance and coursework files

**Owner** Kishan (`@kishan-7070`) · **Reviewer** Yash Gupta (`@yash9359`) · **Branch** `feature/6-private-files`

## Summary

The backend now provides private upload and download routes for attendance photos, teacher study materials, assignment attachments and student homework submissions under `/v1/assets`. Purpose, media type, magic bytes, file size, interrupted uploads and role/batch/ownership access are enforced server-side. No database migration, new dependency or frontend change is included.

Production object storage vendor, final size limits and retention periods remain **pending team approval under D6** ([DATABASE_SCHEMA.md](DATABASE_SCHEMA.md#decisions-for-the-team)). Storage defaults to `disabled` (fail-closed `503`).

## What changed

| File | Change |
| --- | --- |
| [validation.ts](../backend/src/modules/files/validation.ts) | Purpose rules, allowed MIME types, magic-byte sniffing, UUID/idempotency/storage-key validators and server-generated storage key builder. |
| [storage.ts](../backend/src/modules/files/storage.ts) | `FileStorage` abstraction, fail-closed `DisabledStorage`, dev/test-only `LocalPrivateStorage` (atomic staging + symlink/traversal checks + safe fd close before unlink/rename) and `FilesConfig`. |
| [files.service.ts](../backend/src/modules/files/files.service.ts) | Streaming upload validation, interrupted-upload cleanup, `Idempotency-Key` replay/conflict handling (`RequestKey`), download RBAC matrix and reusable `assertAssetUsable()` helper for #13 and #14. |
| [files.module.ts](../backend/src/modules/files/files.module.ts) | `POST /v1/assets` and `GET /v1/assets/:id/content` routes, `FilesErrors` filter and exported `FilesService` / `FileStorage` / `FilesConfig`. |
| [app.ts](../backend/src/app.ts) | Registered `FilesModule` in `AppModule`. |
| [openapi.json](../backend/contracts/openapi.json) | Added `/assets` and `/assets/{id}/content`, `FilePurpose`, `AssetReference`, headers, examples and error codes. |
| [backend/.env.example](../backend/.env.example) | Documented storage provider and proposed D6 defaults without secrets. |
| [backend/package.json](../backend/package.json) | Added `test:files:unit` and `test:files` scripts. |
| [files-unit.test.cjs](../backend/test/files-unit.test.cjs) | No-database HTTP + real `LocalPrivateStorage` test suite covering validation, interruptions, cleanup, RBAC, cross-batch isolation, idempotency and purpose separation. |
| [files.test.cjs](../backend/test/files.test.cjs) | Disposable local PostgreSQL HTTP integration test matching `identity.test.cjs` for reviewer execution. |
| [API_CONTRACTS.md](API_CONTRACTS.md) | Marked #6 operations as implemented pending D6 approval. |

## API summary

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `POST /v1/assets?purpose={ATTENDANCE\|MATERIAL\|ASSIGNMENT\|SUBMISSION}` | `Bearer` (student) or `__Host-ambition` cookie (staff) | Streams raw binary body (`application/pdf`, `image/jpeg`, `image/png`, `image/webp`; images only for `ATTENDANCE`). Optional `Idempotency-Key`. Returns `201` (or `200` on replay) with opaque `AssetReference` and no `storageKey`. |
| `GET /v1/assets/:id/content` | `Bearer` or staff cookie | Streams private file bytes after rechecking live DB permissions. Returns `404` for missing, purged, expired or unauthorized assets. Sets `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` and `Content-Security-Policy: default-src 'none'; sandbox`. |

### Example responses (fictional IDs)

`MATERIAL` upload (`201`):

```json
{
  "id": "00000000-0000-4000-8000-000000000101",
  "purpose": "MATERIAL",
  "mediaType": "application/pdf",
  "bytes": 12480,
  "validatedAt": "2026-12-25T16:00:00.000Z"
}
```

`ATTENDANCE` upload (`201`):

```json
{
  "id": "00000000-0000-4000-8000-000000000102",
  "purpose": "ATTENDANCE",
  "mediaType": "image/jpeg",
  "bytes": 48120,
  "validatedAt": "2026-12-25T16:00:00.000Z",
  "captureId": "00000000-0000-4000-8000-000000000202",
  "captureIssuedAt": "2026-12-25T16:00:00.000Z"
}
```

## Access matrix

| Purpose | Upload allowed | Download allowed | Explicitly denied |
| --- | --- | --- | --- |
| `ATTENDANCE` | Enrolled `STUDENT` | Owner `STUDENT`, assigned `TEACHER` (via `Attendance`), `ADMIN` | `GUARDIAN` (even linked), classmates, unassigned/revoked teachers, pending students |
| `SUBMISSION` | Enrolled `STUDENT` | Owner `STUDENT`, assigned `TEACHER` (via `Submission`), `ADMIN` | `GUARDIAN`, classmates (same batch), other-batch/revoked teachers, pending students |
| `MATERIAL` | Assigned `TEACHER`, `ADMIN` | Enrolled `STUDENT` (published only), assigned `TEACHER`, `ADMIN` | `GUARDIAN`, pending/other-batch students, unpublished drafts for students, revoked teachers |
| `ASSIGNMENT` | Assigned `TEACHER`, `ADMIN` | Enrolled `STUDENT` (published & not cancelled), assigned `TEACHER`, `ADMIN` | `GUARDIAN`, pending/other-batch students, unpublished/cancelled assignments for students, revoked teachers |

Unauthorized download requests return `404 ASSET_NOT_FOUND` to avoid UUID enumeration. `FilesService.assertAssetUsable(tx, { assetId, ownerId, expectedPurpose })` rejects wrong-purpose attachments with `400 WRONG_FILE_PURPOSE` for reuse in #13 and #14.

## Configuration & pending D6 decisions

| Env var | Proposed default | Status |
| --- | --- | --- |
| `FILE_STORAGE_PROVIDER` | `disabled` (`local` allowed only in `development` / `test`) | Production object storage vendor pending D6 approval |
| `LOCAL_STORAGE_DIR` | Required in `local` mode (absolute path outside `public`/`dist`/`src`/`static`/`.next`) | Dev/test only |
| `FILE_MAX_ATTENDANCE_BYTES` | `2097152` (2 MiB; range 1 KiB–10 MiB) | Pending D6 approval |
| `FILE_MAX_COURSEWORK_BYTES` | `10485760` (10 MiB; range 1 KiB–50 MiB) | Pending D6 approval |
| `ATTENDANCE_RETENTION_DAYS` | `90` (range 1–3650) | Pending D6 approval |
| `FILE_IDEMPOTENCY_HOURS` | `24` (range 1–168) | Proposed default |

## Verification & open items

- **Simulated in `test:files:unit`**: `PrismaService` and `IdentityService.authenticate` are mocked in-memory while HTTP routing, `AuthGuard`, stream validation, magic-byte sniffing, interruption cleanup and `LocalPrivateStorage` run for real.
- **Not run in this environment**: `pnpm --filter api test:files` requires local PostgreSQL (`ambition_dev` via Docker), which is not installed on this workstation. Run it against an isolated PostgreSQL instance during PR review to verify real SQL constraints (`Asset` checks, `pg_advisory_xact_lock`, concurrent `Idempotency-Key` race and foreign keys).
- **Integration dependency**: Enrollment and teaching-assignment predicates are currently localized inside `FilesService` and can delegate directly to Yash's shared #9 access module once merged.
- **Still open / deferred**: Production storage adapter (S3/R2/GCS) once D6 approves a vendor, automated purge worker for expired `purgeAfter` assets, malware scanning if required, and all frontend UI work.

```powershell
pnpm check
pnpm build
pnpm --filter api test:files:unit
# Requires local PostgreSQL:
pnpm --filter api test:files
```
