/**
 * MANTRASTRA – Secure Server-Side Provisioning & Quiz Seeding Script
 *
 * Usage:
 *   1. Copy .env.example to .env.local and fill Firebase Admin credentials
 *      plus INITIAL_ADMIN_PASSWORD, INITIAL_MEMBER_1_PASSWORD, INITIAL_MEMBER_2_PASSWORD.
 *   2. Run: npm run provision
 *   3. Remove the INITIAL_*_PASSWORD values from .env.local afterwards.
 *
 * NEVER commit passwords or service account JSON files.
 */
import fs from 'fs';
import path from 'path';
import { cert, initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function usernameDocKey(raw: string): string {
  return normalizeUsername(raw)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function deriveAuthEmail(usernameNormalized: string): string {
  const domain = (process.env.AUTH_EMAIL_DOMAIN || 'mantrastra.internal').trim().toLowerCase();
  const local = usernameNormalized
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return `${local}@${domain}`;
}

async function main() {
  loadEnvFile();

  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
  const privateKey = (process.env.FIREBASE_ADMIN_PRIVATE_KEY || '').replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    console.error(
      'Missing Firebase Admin credentials. Set FIREBASE_ADMIN_PROJECT_ID, FIREBASE_ADMIN_CLIENT_EMAIL, and FIREBASE_ADMIN_PRIVATE_KEY in .env.local.'
    );
    process.exit(1);
  }

  if (getApps().length === 0) {
    initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
  }

  const auth = getAuth();
  const db = getFirestore();

  // Dynamic import of TypeScript quiz bundles via tsx
  const { PREBUILT_QUIZ_BUNDLES } = await import('../src/data/quizzes/index');

  console.log('1) Seeding 6 prebuilt quizzes and 180 questions (with isolated answer keys)...');
  const now = Date.now();
  for (const bundle of PREBUILT_QUIZ_BUNDLES) {
    const batch = db.batch();
    batch.set(
      db.collection('quizzes').doc(bundle.quiz.id),
      { ...bundle.quiz, createdAt: now, updatedAt: now },
      { merge: true }
    );
    for (const q of bundle.questions) {
      batch.set(
        db.collection('questions').doc(q.id),
        {
          id: q.id,
          quizId: q.quizId,
          order: q.order,
          difficulty: q.difficulty,
          topic: q.topic,
          type: q.type,
          prompt: q.prompt,
          ...(q.codeSnippet ? { codeSnippet: q.codeSnippet } : {}),
          options: q.options,
          marks: q.marks,
          active: true,
        },
        { merge: true }
      );
      batch.set(
        db.collection('questionKeys').doc(q.id),
        {
          questionId: q.id,
          quizId: q.quizId,
          correctOptionId: q.correctOptionId,
          explanation: q.explanation,
          referenceUrl: q.referenceUrl,
          topic: q.topic,
          difficulty: q.difficulty,
          marks: q.marks,
        },
        { merge: true }
      );
    }
    await batch.commit();
    console.log(`   ✓ ${bundle.quiz.title} (${bundle.questions.length} questions)`);
  }

  console.log('2) Initializing portal settings...');
  await db.collection('settings').doc('portal').set(
    {
      portalName: 'MANTRASTRA – Team Assessment Portal',
      maxActiveAccounts: 4,
      gitWeight: 50,
      promptWeight: 50,
      updatedAt: now,
      updatedBy: 'provision-script',
    },
    { merge: true }
  );

  console.log('3) Provisioning initial team accounts...');
  const initialAccounts = [
    {
      name: process.env.INITIAL_ADMIN_NAME || 'Anmol Che',
      username: process.env.INITIAL_ADMIN_USERNAME || 'anmol che',
      password: process.env.INITIAL_ADMIN_PASSWORD,
      role: 'admin',
      slotNumber: 1,
      contactEmail: process.env.INITIAL_ADMIN_CONTACT_EMAIL || '',
    },
    {
      name: process.env.INITIAL_MEMBER_1_NAME || 'Amit Che',
      username: process.env.INITIAL_MEMBER_1_USERNAME || 'amit che',
      password: process.env.INITIAL_MEMBER_1_PASSWORD,
      role: 'member',
      slotNumber: 2,
      contactEmail: process.env.INITIAL_MEMBER_1_CONTACT_EMAIL || '',
    },
    {
      name: process.env.INITIAL_MEMBER_2_NAME || 'Janvi Che',
      username: process.env.INITIAL_MEMBER_2_USERNAME || 'janvi che',
      password: process.env.INITIAL_MEMBER_2_PASSWORD,
      role: 'member',
      slotNumber: 3,
      contactEmail: process.env.INITIAL_MEMBER_2_CONTACT_EMAIL || '',
    },
  ];

  for (const acc of initialAccounts) {
    const norm = normalizeUsername(acc.username);
    const uKey = usernameDocKey(norm);
    const authEmail = deriveAuthEmail(norm);

    const existingMap = await db.collection('usernames').doc(uKey).get();
    if (existingMap.exists) {
      const existingUid = (existingMap.data() as { uid: string }).uid;
      await auth.setCustomUserClaims(existingUid, { role: acc.role });
      console.log(`   • ${acc.name} (@${norm}) already exists — claims verified.`);
      continue;
    }

    if (!acc.password || acc.password.length < 8) {
      console.warn(
        `   ! Skipping ${acc.name} (@${norm}): provide INITIAL_*_PASSWORD (>= 8 chars) in .env.local.`
      );
      continue;
    }

    let userRecord;
    try {
      userRecord = await auth.getUserByEmail(authEmail);
    } catch {
      userRecord = await auth.createUser({
        email: authEmail,
        password: acc.password,
        displayName: acc.name,
        disabled: false,
      });
    }

    await auth.setCustomUserClaims(userRecord.uid, { role: acc.role });

    const batch = db.batch();
    batch.set(db.collection('users').doc(userRecord.uid), {
      uid: userRecord.uid,
      name: acc.name,
      username: acc.username,
      usernameNormalized: norm,
      role: acc.role,
      active: true,
      slotNumber: acc.slotNumber,
      mustChangePassword: acc.role === 'member',
      contactEmail: acc.contactEmail,
      createdAt: now,
      updatedAt: now,
    });
    batch.set(db.collection('usernames').doc(uKey), { uid: userRecord.uid });
    batch.set(db.collection('userAuthMeta').doc(userRecord.uid), {
      uid: userRecord.uid,
      authEmail,
      usernameNormalized: norm,
    });
    await batch.commit();

    console.log(`   ✓ Provisioned ${acc.role.toUpperCase()}: ${acc.name} (@${norm}, Slot ${acc.slotNumber})`);
  }

  console.log('\nProvisioning complete! Remember to clear INITIAL_*_PASSWORD values from .env.local.');
}

main().catch((err) => {
  console.error('Provisioning failed:', err);
  process.exit(1);
});
