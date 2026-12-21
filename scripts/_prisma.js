// Shared Prisma client for maintenance scripts (Prisma 7 needs the pg adapter).
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");

try {
  process.loadEnvFile?.(".env");
} catch {
  // no .env file — rely on the environment
}

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

module.exports = { prisma };
