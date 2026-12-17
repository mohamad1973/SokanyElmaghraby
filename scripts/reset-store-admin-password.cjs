/**
 * One-shot: set StoreAdminCredential password from DATABASE_URL.
 * Usage: node scripts/reset-store-admin-password.cjs <newPassword>
 * Does not print the password back.
 */
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

async function main() {
  const newPassword = String(process.argv[2] || "");
  if (newPassword.length < 8) {
    console.error("Password must be at least 8 characters.");
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is required.");
    process.exit(1);
  }

  const username = String(process.env.ADMIN_USERNAME || "mm").trim().toLowerCase();
  const email = String(process.env.ADMIN_EMAIL || "admin@sokany-eg.com").trim().toLowerCase();
  const passwordHash = await bcrypt.hash(newPassword, 12);
  const prisma = new PrismaClient();

  try {
    await prisma.storeAdminCredential.upsert({
      where: { id: "store-admin" },
      create: {
        id: "store-admin",
        username,
        email: email || null,
        passwordHash,
      },
      update: {
        username,
        email: email || null,
        passwordHash,
      },
    });
    console.log(JSON.stringify({ ok: true, username }));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
