import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateBotToken,
  hashBotToken,
  parseSlashCommand,
  signWebhookPayload,
  validateBotHandle,
  validateBotWebhookUrl,
  validateInlineButtons,
} from '../src/lib/botEngine.ts';

test('validateBotHandle accepts valid handles and rejects invalid or reserved handles', () => {
  assert.deepEqual(validateBotHandle('@sol_alpha_bot'), { ok: true, handle: 'sol_alpha_bot' });
  assert.deepEqual(validateBotHandle('whalewatch99'), { ok: true, handle: 'whalewatch99' });

  assert.equal(validateBotHandle('ab').ok, false);
  assert.equal(validateBotHandle('bad-handle!').ok, false);
  assert.equal(validateBotHandle('vyronaintelbot').ok, false);
  assert.equal(validateBotHandle('admin').ok, false);
});

test('validateBotWebhookUrl strictly enforces HTTPS and blocks localhost and private SSRF ranges', () => {
  assert.deepEqual(validateBotWebhookUrl(null), { ok: true, url: null });
  assert.deepEqual(validateBotWebhookUrl(''), { ok: true, url: null });

  const good = validateBotWebhookUrl('https://bot.example.com/vyrona/webhook');
  assert.equal(good.ok, true);

  for (const bad of [
    'http://bot.example.com/hook',
    'https://localhost/hook',
    'https://127.0.0.1:8080/hook',
    'https://0.0.0.0/hook',
    'https://[::1]/hook',
    'https://10.0.0.5/hook',
    'https://192.168.1.10/hook',
    'https://172.16.0.1/hook',
    'https://service.local/hook',
  ]) {
    assert.equal(validateBotWebhookUrl(bad).ok, false, `Expected SSRF block for ${bad}`);
  }
});

test('hashBotToken and signWebhookPayload produce deterministic SHA-256 / HMAC-SHA256 hex digests', async () => {
  const token = generateBotToken();
  assert.match(token, /^vyr_bot_[0-9a-f]{48}$/);

  const h1 = await hashBotToken(token);
  const h2 = await hashBotToken(token);
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.notEqual(h1, token);

  const sig1 = await signWebhookPayload('secret_key', '{"event":"command"}');
  const sig2 = await signWebhookPayload('secret_key', '{"event":"command"}');
  const sigDiff = await signWebhookPayload('other_key', '{"event":"command"}');
  assert.equal(sig1, sig2);
  assert.notEqual(sig1, sigDiff);
  assert.match(sig1, /^[0-9a-f]{64}$/);
});

test('parseSlashCommand parses commands, optional @bot mentions, and arguments cleanly', () => {
  assert.equal(parseSlashCommand('hello world'), null);
  assert.deepEqual(parseSlashCommand('/price SKR'), {
    command: '/price',
    args: 'SKR',
    rawTokens: ['SKR'],
  });
  assert.deepEqual(parseSlashCommand('/alert@vyronaintelbot JUP 1.25'), {
    command: '/alert',
    args: 'JUP 1.25',
    rawTokens: ['JUP', '1.25'],
  });
  assert.deepEqual(parseSlashCommand('/help'), {
    command: '/help',
    args: '',
    rawTokens: [],
  });
});

test('validateInlineButtons enforces 3x3 max grid and blocks cleartext open_url links', () => {
  const valid = validateInlineButtons([
    [
      { label: 'Refresh Price', action: 'callback', data: 'refresh_price:SKR' },
      { label: 'Open Intel', action: 'open_token', data: 'solana_token:SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3' },
    ],
    [{ label: 'CoinGecko', action: 'open_url', data: 'https://www.coingecko.com/' }],
  ]);
  assert.equal(valid.ok, true);

  // Rejects > 3 rows
  assert.equal(
    validateInlineButtons([
      [{ label: '1', action: 'callback', data: 'a' }],
      [{ label: '2', action: 'callback', data: 'b' }],
      [{ label: '3', action: 'callback', data: 'c' }],
      [{ label: '4', action: 'callback', data: 'd' }],
    ]).ok,
    false,
  );

  // Rejects > 3 buttons in a row
  assert.equal(
    validateInlineButtons([
      [
        { label: '1', action: 'callback', data: 'a' },
        { label: '2', action: 'callback', data: 'b' },
        { label: '3', action: 'callback', data: 'c' },
        { label: '4', action: 'callback', data: 'd' },
      ],
    ]).ok,
    false,
  );

  // Rejects cleartext HTTP open_url
  assert.equal(
    validateInlineButtons([[{ label: 'Bad', action: 'open_url', data: 'http://example.com' }]]).ok,
    false,
  );
});
