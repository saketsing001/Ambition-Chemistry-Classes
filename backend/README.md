# Backend

Run `pnpm db:setup` from the workspace root. See [database setup and sample records](../docs/DATABASE.md). The demo tables are for development only.

[OpenAPI examples](contracts/openapi.json) define the shared development responses. Run the [root checks](../README.md) before changing them. This catalogue is synthetic. Only public sample data belongs here.

Keep modules under `src/modules/`. Yash owns identity, membership and attendance. Ayush owns batches, directory and progress. Kishan owns materials, assignments and notifications. Keep database models and secrets inside the backend. Add business routes only with server-side checks and denial tests.
