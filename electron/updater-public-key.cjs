// Public Ed25519 key (SPKI PEM) used to verify update manifest signatures (.yml.sig).
// Generate a keypair with: node scripts/generate-updater-keys.mjs
// Store the PRIVATE key ONLY in GitHub Actions Secrets (ED25519_PRIVATE_KEY).
// Leave empty to use HTTPS + SHA-512 verification only until a keypair is configured.
module.exports = {
  PUBLIC_KEY_PEM: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAZhyox8bg5ljJeE0RNx6+vaMMWY9A6lsGlHwcYztAfcI=
-----END PUBLIC KEY-----`,
};
