// Loads .env for scripts (Next.js does this itself for the app). Import first.
try {
  process.loadEnvFile(".env");
} catch {
  /* no .env file: rely on real environment variables */
}
