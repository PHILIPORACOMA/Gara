// Adds one admin account (the sign-up page only creates customers and professionals).
//
//   ADMIN_PASSWORD='your-password' npm run db:create-admin -- --email you@example.com --name "Your Name"
//
// Options: --email (required), --name (required), --password (or the ADMIN_PASSWORD env var,
// which keeps it out of shell history).
//
// It never wipes anything, so it is safe to run against the production database: point
// DATABASE_URL at it for this one command. Running it again for the same email resets that
// account's password. An existing customer account with that email is promoted to admin.
// A professional account is refused, because it would leave its public profile behind.
import 'dotenv/config';
import { parseArgs } from 'node:util';
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

function fail(message) {
  console.error(`create-admin: ${message}`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    password: { type: 'string' },
  },
});

const email = values.email?.trim().toLowerCase();
const name = values.name?.trim();
const password = values.password ?? process.env.ADMIN_PASSWORD;

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('give a valid --email');
if (!name) fail('give --name');
if (!password || password.length < 8 || Buffer.byteLength(password) > 72) fail('password must be 8 to 72 characters (--password or ADMIN_PASSWORD)');

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash(password, 10);
  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing?.role === 'PROFESSIONAL') fail(`${email} is a professional account; use another email`);

  if (existing) {
    await prisma.user.update({ where: { id: existing.id }, data: { passwordHash, name, role: 'ADMIN' } });
  } else {
    await prisma.user.create({ data: { email, name, passwordHash, role: 'ADMIN' } });
  }

  console.log(`${existing ? 'Updated' : 'Created'} admin ${email}. Log in, then open /admin.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
