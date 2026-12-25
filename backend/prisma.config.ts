import 'dotenv/config'
import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { seed: 'node --env-file-if-exists=.env -r ts-node/register prisma/seed.ts' },
  datasource: { url: process.env.DATABASE_URL },
})
