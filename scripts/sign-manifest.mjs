import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

export function signManifestBytes(manifestBytes, privateKeyPem) {
  const sig = crypto.sign(null, manifestBytes, privateKeyPem);
  return sig.toString('base64');
}

export function verifyManifestBytes(manifestBytes, signatureBase64, publicKeyPem) {
  const sigBuf = Buffer.from(String(signatureBase64 || '').trim(), 'base64');
  if (sigBuf.length === 0) return false;
  return crypto.verify(null, manifestBytes, publicKeyPem, sigBuf);
}

// CLI usage:
//   node scripts/sign-manifest.mjs <path-to-manifest.yml>
//   node scripts/sign-manifest.mjs --verify <path-to-manifest.yml>
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isMain) {
  const args = process.argv.slice(2);
  const verifyMode = args[0] === '--verify';
  const manifestPath = verifyMode ? args[1] : args[0];

  if (!manifestPath) {
    console.error('Usage: node scripts/sign-manifest.mjs [--verify] <path-to-manifest.yml>');
    process.exit(1);
  }

  const resolved = path.resolve(manifestPath);
  if (!fs.existsSync(resolved)) {
    console.error(`Manifest not found: ${resolved}`);
    process.exit(1);
  }

  if (verifyMode) {
    const { PUBLIC_KEY_PEM } = require('../electron/updater-public-key.cjs');
    if (!PUBLIC_KEY_PEM || !PUBLIC_KEY_PEM.trim()) {
      console.error('PUBLIC_KEY_PEM is not configured in electron/updater-public-key.cjs.');
      process.exit(1);
    }
    const sigPath = `${resolved}.sig`;
    if (!fs.existsSync(sigPath)) {
      console.error(`Signature file not found: ${sigPath}`);
      process.exit(1);
    }
    const manifestData = fs.readFileSync(resolved);
    const sigBase64 = fs.readFileSync(sigPath, 'utf8');
    if (!verifyManifestBytes(manifestData, sigBase64, PUBLIC_KEY_PEM)) {
      console.error(`Ed25519 signature verification FAILED for ${resolved}`);
      process.exit(1);
    }
    console.log(`Ed25519 signature verified for ${resolved}`);
    process.exit(0);
  }

  const privateKeyPem = process.env.ED25519_PRIVATE_KEY;
  if (!privateKeyPem || !privateKeyPem.trim()) {
    console.error('ED25519_PRIVATE_KEY environment variable is required to sign update manifests.');
    process.exit(1);
  }

  const data = fs.readFileSync(resolved);
  const signature = signManifestBytes(data, privateKeyPem);
  const sigPath = `${resolved}.sig`;
  fs.writeFileSync(sigPath, `${signature}\n`, 'utf8');
  console.log(`Signed manifest written to ${sigPath}`);
}
