// Vercel must run the same synthetic unit/database regressions before building.
// No test here creates accounts or writes to the configured Supabase project.
await import("./check-env.mjs");
await import("./run-tests.mjs");
