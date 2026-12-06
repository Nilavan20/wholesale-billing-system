import crypto from 'node:crypto';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

console.log('=== Ed25519 Manifest Signing Keypair Generated ===\n');
console.log('1. Paste this PUBLIC key into electron/updater-public-key.cjs:\n');
console.log(publicKey.trim());
console.log('\n2. Add this PRIVATE key to GitHub Actions Secrets as ED25519_PRIVATE_KEY');
console.log('   (NEVER commit the private key to the repository):\n');
console.log(privateKey.trim());
