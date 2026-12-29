const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  const email = 'admin@skpsainik.edu.in';
  const password = 'password123';

  const hashed = await bcrypt.hash(password, 10);

  // Check if already exists
  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    // Update the password and ensure role is admin
    const updated = await prisma.user.update({
      where: { email },
      data: { password: hashed, role: 'admin', name: 'Super Admin' }
    });
    console.log('✅ Admin account updated:', updated.email, '| Role:', updated.role);
  } else {
    // Create fresh
    const created = await prisma.user.create({
      data: {
        name: 'Super Admin',
        email,
        password: hashed,
        role: 'admin'
      }
    });
    console.log('✅ Admin account created:', created.email, '| Role:', created.role);
  }

  console.log('\n🔐 Login Credentials:');
  console.log('   Email   :', email);
  console.log('   Password:', password);
  console.log('   URL     : http://localhost:3001/login');
}

main()
  .catch(e => { console.error('❌ Error:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
