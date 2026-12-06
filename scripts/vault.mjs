#!/usr/bin/env node

/**
 * GPHost — Encrypted Workspace Vault Pipeline
 *
 * Securely compresses and encrypts private workspace assets into gphost-vault.enc:
 * - Environment credentials (.env*, *.local)
 * - Gitignored local scripts, scratchpad files, and agent rules (AGENTS.md, GEMINI.md, .agents/)
 *
 * Encryption: AES-256-GCM + scrypt (N=16384, r=8, p=1) + Gzip level 9.
 * Defense: 2 failed unpack attempts intentionally scramble the local vault container.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const vaultFilePath = path.join(rootDir, 'gphost-vault.enc');
const defenseFilePath = path.join(rootDir, '.vault_attempts');

const APP_LABEL = 'GPHost';
const APP_ID = 'gphost';
const ENV_PASS_KEY = 'GPHOST_VAULT_PASS';
const MAGIC_HEADER = Buffer.from('GPHSVLT1', 'utf8');
const FORMAT_VERSION = 0x01;
const SALT_LEN = 32;
const IV_LEN = 12;
const TAG_LEN = 16;
const SCRYPT_N = 65536;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 128 * 1024 * 1024;
const VAULT_AAD = Buffer.concat([MAGIC_HEADER, Buffer.from([FORMAT_VERSION])]);

const EXCLUDE_DIR_NAMES = new Set([
  'node_modules',
  'target',
  'dist',
  '.next',
  '.turbo',
  '.vercel',
  '.git',
  '.cache',
  'test-results',
  'playwright-report',
]);

const EXCLUDE_FILE_NAMES = new Set([
  path.basename(vaultFilePath),
  '.vault_attempts',
  'Thumbs.db',
  '.DS_Store',
]);

async function resolvePassword(action) {
  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--pass' || arg === '--password' || arg === '-p') {
      const val = process.argv[i + 1];
      if (val) return val;
    } else if (arg.startsWith('--pass=')) {
      return arg.slice('--pass='.length);
    } else if (arg.startsWith('--password=')) {
      return arg.slice('--password='.length);
    }
  }

  if (process.env[ENV_PASS_KEY]) return process.env[ENV_PASS_KEY];
  if (process.env.VAULT_PASSWORD) return process.env.VAULT_PASSWORD;

  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(`\n[${APP_LABEL} Vault] Enter master passphrase to ${action}: `, (answer) => {
      rl.close();
      const trimmed = answer.trim();
      if (!trimmed) {
        console.error('\n[Error] Passphrase cannot be empty.');
        process.exit(1);
      }
      resolve(trimmed);
    });
  });
}

function collectFiles(baseDir, relativePrefix = '') {
  const results = [];
  if (!fs.existsSync(baseDir)) return results;

  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const fullPath = path.join(baseDir, entry.name);
    const relPath = relativePrefix ? path.posix.join(relativePrefix, entry.name) : entry.name;
    if (entry.isDirectory()) {
      if (EXCLUDE_DIR_NAMES.has(entry.name)) continue;
      results.push(...collectFiles(fullPath, relPath));
    } else if (entry.isFile()) {
      if (EXCLUDE_FILE_NAMES.has(entry.name)) continue;
      results.push({ fullPath, relPath });
    }
  }
  return results;
}

async function packVault() {
  console.log(`\n===============================================================`);
  console.log(`   ${APP_LABEL} — Packaging Encrypted Workspace Vault`);
  console.log(`===============================================================\n`);

  const password = await resolvePassword('PACK');
  const filesMap = new Map();

  function addFile(fullPath, relPath) {
    const normalizedRel = relPath.replace(/\\/g, '/');
    if (!filesMap.has(normalizedRel) && fs.existsSync(fullPath)) {
      filesMap.set(normalizedRel, { fullPath, relPath: normalizedRel });
    }
  }

  if (fs.existsSync(rootDir)) {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const name = entry.name.toLowerCase();
      if (
        (name.startsWith('.env') && !name.includes('.example') && !name.includes('.sample')) ||
        name.endsWith('.local') ||
        name.includes('.local.') ||
        name.startsWith('scratch_')
      ) {
        addFile(path.join(rootDir, entry.name), entry.name);
      }
    }
  }

  for (const dirName of ['.local', 'local', '.agents']) {
    const dirPath = path.join(rootDir, dirName);
    if (fs.existsSync(dirPath)) {
      for (const item of collectFiles(dirPath, dirName)) {
        addFile(item.fullPath, item.relPath);
      }
    }
  }

  // Collect gitignored scripts/ files so tracked scripts stay clean in git
  try {
    const ignoredScripts = execFileSync(
      'git',
      ['-C', rootDir, 'ls-files', '--others', '--ignored', '--exclude-standard', 'scripts'],
      { encoding: 'utf8' }
    );
    for (const line of ignoredScripts.split(/\r?\n/)) {
      const rel = line.trim().replace(/\\/g, '/');
      if (!rel || rel.toLowerCase() === 'scripts/vault.mjs') continue;
      addFile(path.join(rootDir, rel), rel);
    }
  } catch {}

  for (const fileName of ['AGENTS.md', 'GEMINI.md', 'PROJECT_RULES.md', 'PROJECT_MAP.json']) {
    const filePath = path.join(rootDir, fileName);
    if (fs.existsSync(filePath)) addFile(filePath, fileName);
  }

  if (filesMap.size === 0) {
    console.error('[Error] No private workspace files found to pack.');
    process.exit(1);
  }

  const manifest = {
    app: APP_ID,
    version: '0.1.3',
    createdAt: new Date().toISOString(),
    files: [],
  };

  let rawBytes = 0;
  for (const [, { fullPath, relPath }] of filesMap.entries()) {
    const buf = fs.readFileSync(fullPath);
    rawBytes += buf.length;
    manifest.files.push({ path: relPath, data: buf.toString('base64') });
    console.log(`  + ${relPath} (${buf.length} bytes)`);
  }

  const compressedData = zlib.gzipSync(Buffer.from(JSON.stringify(manifest), 'utf8'), { level: 9 });
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = crypto.scryptSync(password, salt, 32, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM });

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(VAULT_AAD);
  const ciphertext = Buffer.concat([cipher.update(compressedData), cipher.final()]);
  const tag = cipher.getAuthTag();

  const vaultBuffer = Buffer.concat([
    MAGIC_HEADER,
    Buffer.from([FORMAT_VERSION, 0x00]),
    salt,
    iv,
    tag,
    ciphertext,
  ]);

  if (fs.existsSync(vaultFilePath)) fs.rmSync(vaultFilePath, { force: true });
  fs.writeFileSync(vaultFilePath, vaultBuffer);
  if (fs.existsSync(defenseFilePath)) fs.rmSync(defenseFilePath, { force: true });

  const sha = crypto.createHash('sha256').update(vaultBuffer).digest('hex');
  console.log('\n===============================================================');
  console.log(`  Vault Created: ${path.basename(vaultFilePath)}`);
  console.log(`  Raw -> Packed: ${(rawBytes / 1024).toFixed(1)} KB -> ${(vaultBuffer.length / 1024).toFixed(1)} KB`);
  console.log(`  Files Packed : ${manifest.files.length}`);
  console.log(`  SHA-256      : ${sha.slice(0, 16)}...`);
  console.log('===============================================================\n');
}

async function unpackVault() {
  console.log(`\n===============================================================`);
  console.log(`   ${APP_LABEL} — Unpacking Encrypted Workspace Vault`);
  console.log(`===============================================================\n`);

  if (!fs.existsSync(vaultFilePath)) {
    console.error(`[Error] Vault file not found: ${vaultFilePath}`);
    process.exit(1);
  }

  const password = await resolvePassword('UNPACK');
  const vaultBuffer = fs.readFileSync(vaultFilePath);
  const MIN_HEADER_LEN = MAGIC_HEADER.length + 2 + SALT_LEN + IV_LEN + TAG_LEN;

  if (vaultBuffer.length < MIN_HEADER_LEN || !vaultBuffer.subarray(0, 8).equals(MAGIC_HEADER)) {
    console.error('\n===============================================================');
    console.error(' [CONTAINER CORRUPTED] Invalid vault file or magic header.');
    console.error(' Nice try... go get a life.');
    console.error('===============================================================\n');
    process.exit(1);
  }

  let offset = 8;
  const version = vaultBuffer.readUInt8(offset++);
  if (version !== FORMAT_VERSION) {
    console.error(`[Error] Unsupported vault version: ${version}`);
    process.exit(1);
  }

  const inHeaderAttempts = vaultBuffer.readUInt8(offset++);
  if (inHeaderAttempts >= 2) {
    console.error('\n===============================================================');
    console.error(' [LOCKED] Maximum failed attempts (2/2) reached. Vault container is scrambled.');
    console.error(' Nice try, hacker... go get a life.');
    console.error('===============================================================\n');
    process.exit(1);
  }

  const salt = vaultBuffer.subarray(offset, offset + SALT_LEN); offset += SALT_LEN;
  const iv = vaultBuffer.subarray(offset, offset + IV_LEN); offset += IV_LEN;
  const tag = vaultBuffer.subarray(offset, offset + TAG_LEN); offset += TAG_LEN;
  const ciphertext = vaultBuffer.subarray(offset);

  let compressedData;
  try {
    const key = crypto.scryptSync(password, salt, 32, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM });
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(VAULT_AAD);
    decipher.setAuthTag(tag);
    compressedData = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    let sidecarAttempts = 0;
    try {
      if (fs.existsSync(defenseFilePath)) {
        sidecarAttempts = JSON.parse(fs.readFileSync(defenseFilePath, 'utf8')).attempts || 0;
      }
    } catch {}
    const failedAttempts = Math.max(inHeaderAttempts, sidecarAttempts) + 1;
    if (failedAttempts < 2) {
      try { const fd = fs.openSync(vaultFilePath, 'r+'); fs.writeSync(fd, Buffer.from([failedAttempts]), 0, 1, 9); fs.closeSync(fd); } catch {}
      try { fs.writeFileSync(defenseFilePath, JSON.stringify({ attempts: failedAttempts, timestamp: new Date().toISOString() })); } catch {}
      console.error('\n===============================================================');
      console.error(' [ACCESS DENIED] Attempt 1/2 failed. 1 attempt remaining before vault scrambles.');
      console.error(' Nice try... go get a life.');
      console.error('===============================================================\n');
    } else {
      try {
        fs.writeFileSync(vaultFilePath, crypto.randomBytes(vaultBuffer.length));
        if (fs.existsSync(defenseFilePath)) fs.rmSync(defenseFilePath, { force: true });
      } catch {}
      console.error('\n===============================================================');
      console.error(' [SECURITY TRIGGERED] Attempt 2/2 failed. Local vault container scrambled.');
      console.error(' Nice try, hacker... go get a life.');
      console.error('===============================================================\n');
    }
    process.exit(1);
  }

  if (inHeaderAttempts > 0) {
    try { const fd = fs.openSync(vaultFilePath, 'r+'); fs.writeSync(fd, Buffer.from([0x00]), 0, 1, 9); fs.closeSync(fd); } catch {}
  }
  if (fs.existsSync(defenseFilePath)) fs.rmSync(defenseFilePath, { force: true });

  const manifest = JSON.parse(zlib.gunzipSync(compressedData).toString('utf8'));
  for (const item of manifest.files) {
    const fullPath = path.join(rootDir, item.path);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    const content = Buffer.from(item.data, 'base64');
    fs.writeFileSync(fullPath, content);
    console.log(`  + Restored: ${item.path} (${content.length} bytes)`);
  }

  console.log('\n===============================================================');
  console.log(`  Vault unpacked cleanly (${manifest.files.length} files restored).`);
  console.log('===============================================================\n');
}

function statusVault() {
  console.log('\n===============================================================');
  console.log(`   ${APP_LABEL} — Vault Status`);
  console.log('===============================================================');
  if (fs.existsSync(vaultFilePath)) {
    const stat = fs.statSync(vaultFilePath);
    console.log('  Status    : EXISTS');
    console.log(`  File      : ${path.basename(vaultFilePath)}`);
    console.log(`  Size      : ${(stat.size / 1024).toFixed(1)} KB`);
    console.log(`  Modified  : ${stat.mtime.toLocaleString()}`);
    console.log(`  Cipher    : AES-256-GCM (scrypt N=${SCRYPT_N}, r=${SCRYPT_R}, p=${SCRYPT_P})`);
  } else {
    console.log('  Status    : NOT CREATED');
    console.log('  Run       : npm run vault:pack');
  }
  console.log('===============================================================\n');
}

const command = (process.argv[2] || 'status').toLowerCase();
switch (command) {
  case 'pack':
    packVault().catch((err) => { console.error('Pack error:', err); process.exit(1); });
    break;
  case 'unpack':
    unpackVault().catch((err) => { console.error('Unpack error:', err); process.exit(1); });
    break;
  case 'status':
    statusVault();
    break;
  default:
    console.log('Usage: node scripts/vault.mjs [pack|unpack|status] [--pass <password>]');
}
