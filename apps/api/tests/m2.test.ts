import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAddressDecoder } from '@solana/kit';
import { createSignInMessage } from '@solana/wallet-standard-util';
import { signVyronaJwt, verifyVyronaJwt } from '../src/lib/jwt.ts';
import { pickUnclaimedSgtMint } from '../src/lib/seeker.ts';
import { buildSiwsChallenge, verifySiwsSignaturePayload } from '../src/lib/siws.ts';
import { normalizeSupabaseUrl } from '../src/lib/supabase.ts';
import { isValidSolanaAddress } from '../src/types.ts';

test('HS256 JWT sign & verify round-trip, tamper rejection, and expiry rejection', async () => {
  const secret = 'test-super-secret-jwt-key-vyrona-2026';
  const wallet = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';

  const token = await signVyronaJwt({ walletAddress: wallet, hasSgt: true, ttlSeconds: 300 }, secret);
  const verified = await verifyVyronaJwt(token, secret);
  assert.ok(verified);
  assert.equal(verified.sub, wallet);
  assert.equal(verified.has_sgt, true);
  assert.equal(verified.role, 'authenticated');

  const wrongSecret = await verifyVyronaJwt(token, 'wrong-secret');
  assert.equal(wrongSecret, null);

  const expired = await signVyronaJwt({ walletAddress: wallet, hasSgt: false, ttlSeconds: -10 }, secret);
  assert.equal(await verifyVyronaJwt(expired, secret), null);
});

test('SIWS Ed25519 signature verification passes valid payload and rejects tamper/domain/expiry', async () => {
  const keyPair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
  const walletAddress = getAddressDecoder().decode(pubRaw).toString();

  const challenge = buildSiwsChallenge('vyrona-web.pages.dev');
  const input = {
    domain: challenge.domain,
    address: walletAddress,
    statement: challenge.statement,
    uri: challenge.uri,
    version: challenge.version,
    chainId: challenge.chainId,
    nonce: challenge.nonce,
    issuedAt: challenge.issuedAt,
    expirationTime: challenge.expirationTime,
  };

  const messageBytes = createSignInMessage(input);
  const sigBytes = new Uint8Array(await crypto.subtle.sign('Ed25519', keyPair.privateKey, messageBytes));

  const okRes = verifySiwsSignaturePayload({
    expectedDomain: challenge.domain,
    expectedNonce: challenge.nonce,
    request: {
      input,
      output: {
        account: { address: walletAddress, publicKey: Array.from(pubRaw) },
        signedMessage: Array.from(messageBytes),
        signature: Array.from(sigBytes),
      },
    },
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) assert.equal(okRes.walletAddress, walletAddress);

  // Tampered signature byte must fail
  const tamperedSig = new Uint8Array(sigBytes);
  tamperedSig[0] ^= 0xff;
  const badSig = verifySiwsSignaturePayload({
    expectedDomain: challenge.domain,
    expectedNonce: challenge.nonce,
    request: {
      input,
      output: {
        account: { address: walletAddress },
        signedMessage: Array.from(messageBytes),
        signature: Array.from(tamperedSig),
      },
    },
  });
  assert.equal(badSig.ok, false);

  // Domain mismatch must fail
  const badDomain = verifySiwsSignaturePayload({
    expectedDomain: 'evil.example.com',
    expectedNonce: challenge.nonce,
    request: {
      input,
      output: {
        account: { address: walletAddress },
        signedMessage: Array.from(messageBytes),
        signature: Array.from(sigBytes),
      },
    },
  });
  assert.equal(badDomain.ok, false);

  // Expired challenge must fail
  const expiredRes = verifySiwsSignaturePayload({
    expectedDomain: challenge.domain,
    expectedNonce: challenge.nonce,
    nowMs: Date.parse(challenge.expirationTime) + 1000,
    request: {
      input,
      output: {
        account: { address: walletAddress },
        signedMessage: Array.from(messageBytes),
        signature: Array.from(sigBytes),
      },
    },
  });
  assert.equal(expiredRes.ok, false);
});

test('Seen-mint SGT replay guard rejects already-claimed mint and preserves base58 case', () => {
  const mintA = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te';
  const mintB = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';

  assert.equal(pickUnclaimedSgtMint([mintA], new Set([mintA])), null);
  assert.equal(pickUnclaimedSgtMint([mintA, mintB], new Set([mintA])), mintB);
  assert.equal(pickUnclaimedSgtMint([mintA], new Set()), mintA);

  assert.equal(isValidSolanaAddress(mintA), true);
  assert.equal(isValidSolanaAddress(mintA.toLowerCase()), true); // still base58 chars, never mutate
  assert.equal(isValidSolanaAddress('0x1234567890abcdef'), false);
  assert.equal(normalizeSupabaseUrl('https://abc.supabase.co/rest/v1/'), 'https://abc.supabase.co');
});
