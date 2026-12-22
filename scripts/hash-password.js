import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const scrypt = promisify(scryptCallback);
const prompt = readline.createInterface({ input: stdin, output: stdout });

try {
  const password = await prompt.question('New admin password (minimum 12 characters): ');
  if (password.length < 12) throw new Error('Password must contain at least 12 characters.');
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, 64);
  stdout.write(`Set ADMIN_PASSWORD_HASH=${salt}:${derived.toString('hex')} in the backend .env\n`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  prompt.close();
}
