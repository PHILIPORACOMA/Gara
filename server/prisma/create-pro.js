// Adds one verified professional account, without touching any other data.
//
//   PRO_PASSWORD='your-password' npm run db:create-pro -- --email you@example.com --name "Your Name"
//
// Options: --email (required), --name (required), --display-name, --category HAIR|NAILS|MAKEUP
// (default HAIR), --password (or the PRO_PASSWORD env var, which keeps it out of shell history).
//
// Unlike seed.js this never wipes anything, so it is safe to run against the production database:
// point DATABASE_URL at it for this one command. Running it again for the same email resets that
// account's password and marks the profile verified; services, photos and hours are left alone.
import 'dotenv/config';
import { parseArgs } from 'node:util';
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

const CATEGORIES = ['HAIR', 'NAILS', 'MAKEUP'];
const STARTER_SERVICE = {
  HAIR: ['Haircut and blow-dry', 450, 45],
  NAILS: ['Gel manicure', 550, 60],
  MAKEUP: ['Soft glam', 1500, 60],
};

function fail(message) {
  console.error(`create-pro: ${message}`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    'display-name': { type: 'string' },
    category: { type: 'string', default: 'HAIR' },
    password: { type: 'string' },
  },
});

const email = values.email?.trim().toLowerCase();
const name = values.name?.trim();
const password = values.password ?? process.env.PRO_PASSWORD;
const category = values.category.toUpperCase();

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('give a valid --email');
if (!name) fail('give --name');
if (!password || password.length < 8 || Buffer.byteLength(password) > 72) fail('password must be 8 to 72 characters (--password or PRO_PASSWORD)');
if (!CATEGORIES.includes(category)) fail(`--category must be one of ${CATEGORIES.join(', ')}`);

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash(password, 10);
  const now = new Date();
  const existing = await prisma.user.findUnique({ where: { email }, include: { professionalProfile: true } });

  if (existing && existing.role !== 'PROFESSIONAL') fail(`${email} already exists as ${existing.role}; use another email`);

  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data: { passwordHash, name } })
    : await prisma.user.create({ data: { email, name, passwordHash, role: 'PROFESSIONAL' } });

  if (existing?.professionalProfile) {
    await prisma.professionalProfile.update({
      where: { id: existing.professionalProfile.id },
      data: { verificationStatus: 'APPROVED', rejectionReason: null, verifiedAt: now },
    });
  } else {
    const [serviceName, price, durationMin] = STARTER_SERVICE[category];
    await prisma.professionalProfile.create({
      data: {
        userId: user.id,
        displayName: values['display-name']?.trim() || name,
        serviceMode: 'BOTH',
        verificationStatus: 'APPROVED',
        submittedAt: now,
        verifiedAt: now,
        availabilityUpdatedAt: now,
        categories: { create: [{ category }] },
        areas: { create: [{ area: 'Cebu City' }] },
        // Mon to Sat, 9 AM to 6 PM (minutes after midnight, Manila time).
        availability: { create: [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startMin: 540, endMin: 1080 })) },
        services: { create: [{ name: serviceName, category, price, durationMin }] },
      },
    });
  }

  console.log(`${existing ? 'Updated' : 'Created'} verified professional ${email}.`);
  console.log('Log in, then add your contact links, photos, services and hours from the pro dashboard.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
