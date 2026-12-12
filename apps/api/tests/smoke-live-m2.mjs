import assert from 'node:assert/strict';
import { getAddressDecoder } from '@solana/kit';
import { createSignInMessage } from '@solana/wallet-standard-util';

const BASE = process.env.VYRONA_API_URL ?? 'https://vyrona-api.terminall.workers.dev';

// 1. Live seeded public channels
const roomsRes = await fetch(`${BASE}/api/rooms`);
assert.equal(roomsRes.status, 200, `GET /api/rooms returned ${roomsRes.status}`);
const { rooms } = await roomsRes.json();
console.log('1) Seeded rooms:', rooms.map((r) => r.slug + (r.isSgtGated ? ' [SGT]' : '')).join(', '));
const pulseRoom = rooms.find((r) => r.slug === 'solana-pulse');
const alphaRoom = rooms.find((r) => r.slug === 'seeker-verified-alpha');
assert.ok(pulseRoom && alphaRoom, 'Missing seeded channels');

// 2. Public read-only messages on #solana-pulse
const pubMsgsRes = await fetch(`${BASE}/api/rooms/${pulseRoom.id}/messages`);
assert.equal(pubMsgsRes.status, 200, 'Public channel messages should return 200');
const { messages: pubMsgs } = await pubMsgsRes.json();
console.log('2) Public welcome messages in #solana-pulse:', pubMsgs.length);

// 3. Full live SIWS login with disposable Ed25519 keypair
const kp = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
const wallet = getAddressDecoder().decode(pubRaw).toString();

const nonceRes = await fetch(`${BASE}/api/auth/siws/nonce`, { method: 'POST' });
assert.equal(nonceRes.status, 200, 'POST /api/auth/siws/nonce should return 200');
const challenge = await nonceRes.json();

const siwsInput = {
  domain: challenge.domain,
  address: wallet,
  statement: challenge.statement,
  uri: challenge.uri,
  version: challenge.version,
  chainId: challenge.chainId,
  nonce: challenge.nonce,
  issuedAt: challenge.issuedAt,
  expirationTime: challenge.expirationTime,
};
const msgBytes = createSignInMessage(siwsInput);
const sigBytes = new Uint8Array(await crypto.subtle.sign('Ed25519', kp.privateKey, msgBytes));

const verifyPayload = {
  input: siwsInput,
  output: {
    account: { address: wallet },
    signedMessage: Array.from(msgBytes),
    signature: Array.from(sigBytes),
  },
};

const verifyRes = await fetch(`${BASE}/api/auth/siws/verify`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(verifyPayload),
});
const verifyJson = await verifyRes.json();
assert.equal(verifyRes.status, 200, `SIWS verify failed: ${JSON.stringify(verifyJson)}`);
console.log(
  `3) Live SIWS login OK -> wallet=${verifyJson.user.walletAddress.slice(0, 8)}..., hasSgt=${verifyJson.user.hasSgt}, skrDomain=${verifyJson.user.skrDomain}`,
);
const jwt = verifyJson.token;

// 4. Replay same nonce -> MUST return 401
const replayRes = await fetch(`${BASE}/api/auth/siws/verify`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(verifyPayload),
});
assert.equal(replayRes.status, 401, 'Replayed nonce MUST return 401');
const replayJson = await replayRes.json();
console.log(`4) Nonce replay rejected cleanly -> HTTP 401 (${replayJson.error?.code})`);

// 5. Server-side SGT gate on #seeker-verified-alpha -> MUST return 403
const gatedRes = await fetch(`${BASE}/api/rooms/${alphaRoom.id}/messages`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` },
  body: JSON.stringify({ body: 'Attempting to post without SGT' }),
});
assert.equal(gatedRes.status, 403, 'Non-SGT post in #seeker-verified-alpha MUST return 403');
const gatedJson = await gatedRes.json();
console.log(`5) Server-side SGT gate enforced -> HTTP 403 (${gatedJson.error?.code})`);

// 6. Send message & toggle reaction in #solana-pulse
const sendRes = await fetch(`${BASE}/api/rooms/${pulseRoom.id}/messages`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` },
  body: JSON.stringify({ body: 'M2 live verification smoke test' }),
});
assert.equal(sendRes.status, 201, 'Message send should return 201');
const { message: sentMsg } = await sendRes.json();

const reactRes = await fetch(
  `${BASE}/api/rooms/${pulseRoom.id}/messages/${sentMsg.id}/reactions`,
  {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` },
    body: JSON.stringify({ emoji: '🔥' }),
  },
);
assert.equal(reactRes.status, 200, 'Reaction toggle should return 200');
const reactJson = await reactRes.json();
assert.deepEqual(reactJson.reactions['🔥'], [wallet]);
console.log(
  `6) Message send + reaction toggle OK (encryptionVersion=${sentMsg.encryptionVersion})`,
);

// 7. Clean up disposable test account via DELETE /api/account
const delRes = await fetch(`${BASE}/api/account`, {
  method: 'DELETE',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` },
  body: JSON.stringify({ confirm: 'DELETE_MY_DATA' }),
});
assert.equal(delRes.status, 200, 'DELETE /api/account should return 200');
const delJson = await delRes.json();
assert.equal(delJson.deleted, true);
console.log('7) DELETE /api/account cleaned up disposable test user OK');
