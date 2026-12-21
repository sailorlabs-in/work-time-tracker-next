// Usage: node scripts/demote-user.js <email>
// Demotes a user from admin and signs out their existing sessions.
const { prisma } = require("./_prisma");

async function main() {
  const email = (process.argv[2] || "").trim();
  if (!email) {
    console.error("Usage: node scripts/demote-user.js <email>");
    process.exitCode = 1;
    return;
  }
  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  });
  if (!user) {
    console.error(`No user with email ${email}`);
    process.exitCode = 1;
    return;
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { isAdmin: false, sessionVersion: { increment: 1 } },
    select: { id: true, email: true, name: true, isAdmin: true },
  });
  console.log("Updated user:", updated);
}

main()
  .catch((e) => {
    console.error("Error updating user:", e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
