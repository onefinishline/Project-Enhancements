// Give someone a working sign-in without the emailed link: creates the account if needed,
// sets a new random password, marks the email as confirmed, and prints the password to pass on.
// Any existing sign-ins for that person are ended.
// Usage: npm run set-password -- <email> --name "Full Name"   (name is needed only for a new account)
//        npm run set-password -- <email>                      (existing account: just reset the password)
const crypto = require('crypto');
const db = require('../src/db');
const auth = require('../src/auth');

async function main() {
  const args = process.argv.slice(2);
  const email = (args[0] || '').trim().toLowerCase();
  const nameAt = args.indexOf('--name');
  const name = nameAt >= 0 ? (args[nameAt + 1] || '').trim() : '';
  if (!email || email.startsWith('--')) {
    console.error('Usage: npm run set-password -- <email> [--name "Full Name"]');
    return 1;
  }
  if (!auth.isAllowedEmail(email)) {
    console.error(`[PASSWORD] Only @${auth.ALLOWED_DOMAIN} addresses can sign in.`);
    return 1;
  }

  await db.init();
  // Readable and easy to type: 4 groups of 4 letters/digits, without look-alikes (0/O, 1/l/I).
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const password = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => chars[crypto.randomInt(chars.length)]).join('')).join('-');
  const hash = await auth.hashPassword(password);

  const user = await db.one('SELECT id, name FROM users WHERE lower(email) = $1', [email]);
  let who;
  if (user) {
    await db.tx(async (t) => {
      await t.run(`UPDATE users SET password_hash = $1, name = COALESCE($2, name),
        email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $3`, [hash, name || null, user.id]);
      await t.run('DELETE FROM sessions WHERE user_id = $1', [user.id]);
    });
    who = name || user.name;
  } else {
    if (!name) {
      console.error(`[PASSWORD] No account for ${email} yet. Add --name "Full Name" to create one.`);
      return 1;
    }
    await db.run(`INSERT INTO users (email, name, password_hash, email_verified_at) VALUES ($1, $2, $3, now())`,
      [email, name, hash]);
    who = name;
  }
  console.log(`[PASSWORD] ${user ? 'Password reset' : 'Account created'} for ${who} <${email}>.`);
  console.log(`[PASSWORD] Password: ${password}`);
  console.log('[PASSWORD] They can change it any time with "Forgot password?" on the Sign in page.');
  return 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((err) => { console.error('[PASSWORD]', err.message); process.exitCode = 1; })
  .finally(() => db.end());
