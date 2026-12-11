const test = require('node:test');
const assert = require('node:assert');
const { createHmac } = require('node:crypto');
const { verifySignature, buildRequest } = require('../dist/nodes/Spaces/GenericFunctions');
const { Spaces } = require('../dist/nodes/Spaces/Spaces.node');
const { SpacesTrigger } = require('../dist/nodes/SpacesTrigger/SpacesTrigger.node');
const { SpacesApi } = require('../dist/credentials/SpacesApi.credentials');

const sign = (secret, body, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

test('signature: good, wrong secret, tampered, old, garbage', () => {
  const body = '{"id":"evt_1","type":"message.received"}';
  assert.equal(verifySignature(sign('whsec_a', body), body, 'whsec_a'), true);
  assert.equal(verifySignature(sign('whsec_a', body), body, 'whsec_b'), false);
  assert.equal(verifySignature(sign('whsec_a', body), body + ' ', 'whsec_a'), false);
  assert.equal(verifySignature(sign('whsec_a', body, Math.floor(Date.now() / 1000) - 600), body, 'whsec_a'), false);
  assert.equal(verifySignature('nonsense', body, 'whsec_a'), false);
  assert.equal(verifySignature(undefined, body, 'whsec_a'), false);
  assert.equal(verifySignature('t=1,v1=zz', body, 'whsec_a'), false);
});

test('buildRequest drops empty query values and sets the idempotency key', () => {
  const r = buildRequest('https://api.spacesos.com/v1/', 'POST', '/x', { qs: { a: '', b: 1, c: undefined }, body: { text: 'hi' }, idempotencyKey: 'k-12345678' });
  assert.equal(r.url, 'https://api.spacesos.com/v1/x');
  assert.deepEqual(r.qs, { b: 1 });
  assert.deepEqual(r.headers, { 'Idempotency-Key': 'k-12345678' });
  assert.deepEqual(r.body, { text: 'hi' });
});

test('credential sends a Bearer key and tests GET /me', () => {
  const c = new SpacesApi();
  assert.equal(c.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
  assert.equal(c.test.request.url, '/me');
});

function execCtx(params, responses, calls) {
  return {
    getInputData: () => [{ json: {} }],
    getNodeParameter: (n, _i, d) => (n in params ? params[n] : d),
    getCredentials: async () => ({ apiKey: 'spc_test', baseUrl: 'https://api.spacesos.com/v1' }),
    getNode: () => ({ name: 'Spaces' }),
    continueOnFail: () => false,
    helpers: {
      httpRequestWithAuthentication: async function (cred, req) { calls.push({ cred, req }); return responses.shift(); },
      returnJsonArray: (d) => (Array.isArray(d) ? d : [d]).map((json) => ({ json })),
      constructExecutionMetaData: (items, { itemData }) => items.map((x) => ({ ...x, pairedItem: itemData })),
    },
  };
}

test('message reply posts text with an idempotency key and flags held approvals', async () => {
  const calls = [];
  const ctx = execCtx({ resource: 'message', operation: 'reply', accountId: 'acc 1', chatId: 'chat/2', text: 'Hello' },
    [{ statusCode: 202, body: { approval_id: 'ap1', status: 'pending' } }], calls);
  const [out] = await new Spaces().execute.call(ctx);
  assert.equal(calls[0].cred, 'spacesApi');
  assert.equal(calls[0].req.method, 'POST');
  assert.equal(calls[0].req.url, 'https://api.spacesos.com/v1/messaging/accounts/acc%201/chats/chat%2F2/messages');
  assert.deepEqual(calls[0].req.body, { text: 'Hello' });
  assert.match(calls[0].req.headers['Idempotency-Key'], /^[0-9a-f-]{36}$/);
  assert.equal(out[0].json.held_for_approval, true);
});

test('chat start sends to.phone', async () => {
  const calls = [];
  const ctx = execCtx({ resource: 'chat', operation: 'start', accountId: 'a', toType: 'phone', to: '+15551234567', text: 'Hi' },
    [{ statusCode: 201, body: { chat_id: 'c' } }], calls);
  const [out] = await new Spaces().execute.call(ctx);
  assert.deepEqual(calls[0].req.body, { to: { phone: '+15551234567' }, text: 'Hi' });
  assert.equal(out[0].json.held_for_approval, false);
});

test('chats and accounts and events list into items', async () => {
  let calls = [];
  let [out] = await new Spaces().execute.call(execCtx({ resource: 'chat', operation: 'getAll', accountId: 'a', limit: 10, filters: { unread: true } },
    [{ statusCode: 200, body: { chats: [{ id: 'c1' }, { id: 'c2' }], next_cursor: null } }], calls));
  assert.deepEqual(calls[0].req.qs, { limit: 10, unread: 'true' });
  assert.equal(out.length, 2);

  calls = [];
  [out] = await new Spaces().execute.call(execCtx({ resource: 'message', operation: 'getAll', accountId: 'a', chatId: 'c1', limit: 2 },
    [{ statusCode: 200, body: { messages: [{ id: 'm1' }, { id: 'm2' }], next_cursor: 'p:x' } }], calls));
  assert.equal(out.length, 2);
  assert.equal(out[1].json.id, 'm2');

  calls = [];
  [out] = await new Spaces().execute.call(execCtx({ resource: 'account', operation: 'getAll', limit: 5 },
    [{ statusCode: 200, body: { accounts: [{ id: 'a1' }], total: 1 } }], calls));
  assert.equal(calls[0].req.url, 'https://api.spacesos.com/v1/messaging/accounts');
  assert.equal(out[0].json.id, 'a1');

  calls = [];
  [out] = await new Spaces().execute.call(execCtx({ resource: 'event', operation: 'getAll', after: 'now', types: ['message.received', 'comment.received'], wait: 0, limit: 50 },
    [{ statusCode: 200, body: { events: [{ id: 'e1' }], next_cursor: 'cur2' } }], calls));
  assert.equal(calls[0].req.url, 'https://api.spacesos.com/v1/events');
  assert.equal(calls[0].req.qs.types, 'message.received,comment.received');
  assert.equal(out[0].json.next_cursor, 'cur2');
});

function hookCtx(staticData, params, responses, calls, url = 'https://n8n.example.com/webhook/abc/webhook') {
  return {
    getWorkflowStaticData: () => staticData,
    getNodeWebhookUrl: () => url,
    getNodeParameter: (n, d) => (n in params ? params[n] : d),
    getCredentials: async () => ({ apiKey: 'spc_test' }),
    getNode: () => ({ name: 'Spaces Trigger' }),
    logger: { warn() {} },
    helpers: { httpRequestWithAuthentication: async (cred, req) => { calls.push(req); return responses.shift(); } },
  };
}

test('trigger registers, checks and removes its webhook', async () => {
  const hooks = new SpacesTrigger().webhookMethods.default;
  const sd = {}; const calls = [];
  await hooks.create.call(hookCtx(sd, { events: ['message.received'], accountId: 'acc1' }, [{ statusCode: 201, body: { id: 'wh1', secret: 'whsec_x' } }], calls));
  assert.deepEqual(calls[0].body, { url: 'https://n8n.example.com/webhook/abc/webhook', events: ['message.received'], account_id: 'acc1' });
  assert.equal(sd.webhookId, 'wh1'); assert.equal(sd.secret, 'whsec_x');
  assert.equal(await hooks.checkExists.call(hookCtx(sd, {}, [{ statusCode: 200, body: { webhooks: [{ id: 'wh1', url: 'https://n8n.example.com/webhook/abc/webhook' }] } }], [])), true);
  await hooks.delete.call(hookCtx(sd, {}, [{ statusCode: 200, body: {} }], calls));
  assert.equal(calls[1].method, 'DELETE'); assert.equal(calls[1].url, 'https://api.spacesos.com/v1/events/webhooks/wh1');
  assert.equal(sd.webhookId, undefined);
});

test('trigger refuses a non-https webhook URL', async () => {
  const hooks = new SpacesTrigger().webhookMethods.default;
  await assert.rejects(hooks.create.call(hookCtx({}, { events: ['message.received'] }, [], [], 'http://localhost:5678/webhook/x')), /public https/);
});

function webhookCtx(sd, headers, event, params = {}) {
  const raw = JSON.stringify(event); const res = { code: 0 };
  return {
    res,
    ctx: {
      getRequestObject: () => ({ rawBody: Buffer.from(raw), body: event }),
      getHeaderData: () => ({ ...headers, 'spacesos-signature': headers.sig === undefined ? sign(sd.secret, raw) : headers.sig }),
      getWorkflowStaticData: () => sd,
      getBodyData: () => event,
      getNodeParameter: (n, d) => (n in params ? params[n] : d),
      getResponseObject: () => ({ status(c) { res.code = c; return this; }, send() { return this; }, end() {} }),
      helpers: { returnJsonArray: (d) => d.map((json) => ({ json })) },
    },
  };
}

test('trigger accepts signed events, skips repeats, own messages and bad signatures', async () => {
  const t = new SpacesTrigger(); const sd = { secret: 'whsec_x', seen: [] };
  const ev = { id: 'evt1', type: 'message.received', data: { chat_id: 'c', message: { text: 'hi', is_sender: false } } };
  let r = await t.webhook.call(webhookCtx(sd, { 'spacesos-event-id': 'evt1' }, ev).ctx);
  assert.equal(r.workflowData[0][0].json.id, 'evt1');
  r = await t.webhook.call(webhookCtx(sd, { 'spacesos-event-id': 'evt1' }, ev).ctx);
  assert.deepEqual(r.workflowData, []);
  const own = { id: 'evt2', type: 'message.received', data: { message: { is_sender: true } } };
  r = await t.webhook.call(webhookCtx(sd, {}, own).ctx);
  assert.deepEqual(r.workflowData, []);
  const bad = webhookCtx(sd, { sig: 't=1,v1=00' }, { id: 'evt3', type: 'message.received' });
  r = await t.webhook.call(bad.ctx);
  assert.equal(r.noWebhookResponse, true); assert.equal(bad.res.code, 401);
});

// Options collection (version 2) and back-compat (version 1), checked against n8n's own parameter
// resolution: n8n rebuilds node.parameters from the description for the node's version, and
// getNodeParameter throws when the value and the fallback are both undefined.
const { NodeHelpers } = require('n8n-workflow');

function resolved(nodeType, typeVersion, saved) {
  const node = { name: 'n', type: 'x', typeVersion, parameters: saved };
  return NodeHelpers.getNodeParameters(nodeType.description.properties, saved, true, false, node, nodeType.description);
}

function n8nGet(params, name, fallback) {
  const value = name.split('.').reduce((o, k) => (o == null ? undefined : o[k]), params);
  const out = value === undefined ? fallback : value;
  if (out === undefined) throw new Error(`Could not get parameter "${name}"`);
  return out;
}

function versionedCtx(typeVersion, saved, responses, calls) {
  const params = resolved(new Spaces(), typeVersion, saved);
  const ctx = execCtx({}, responses, calls);
  ctx.getNodeParameter = (n, _i, d) => n8nGet(params, n, d);
  ctx.getNode = () => ({ name: 'Spaces', typeVersion });
  return ctx;
}

test('new nodes default to version 2', () => {
  assert.equal(new Spaces().description.defaultVersion, 2);
  assert.equal(new SpacesTrigger().description.defaultVersion, 2);
});

test('version 1 workflows keep their top-level channel and event fields', async () => {
  let calls = [];
  await new Spaces().execute.call(versionedCtx(1, { resource: 'account', operation: 'getAll', channel: 'whatsapp' },
    [{ statusCode: 200, body: { accounts: [] } }], calls));
  assert.equal(calls[0].req.qs.channel, 'whatsapp');

  calls = [];
  await new Spaces().execute.call(versionedCtx(1, { resource: 'event', operation: 'getAll', after: 'cur1', types: ['comment.received'], wait: 5 },
    [{ statusCode: 200, body: { events: [], next_cursor: 'c' } }], calls));
  assert.deepEqual(calls[0].req.qs, { after: 'cur1', types: 'comment.received', wait: 5, limit: 50 });

  calls = [];
  await new Spaces().execute.call(versionedCtx(1, { resource: 'event', operation: 'getAll' },
    [{ statusCode: 200, body: { events: [], next_cursor: 'c' } }], calls));
  assert.deepEqual(calls[0].req.qs, { types: 'message.received', wait: 0, limit: 50 });
});

test('version 2 reads the Options collection, with the same defaults', async () => {
  let calls = [];
  await new Spaces().execute.call(versionedCtx(2, { resource: 'account', operation: 'getAll', options: { channel: 'linkedin' } },
    [{ statusCode: 200, body: { accounts: [] } }], calls));
  assert.equal(calls[0].req.qs.channel, 'linkedin');

  calls = [];
  await new Spaces().execute.call(versionedCtx(2, { resource: 'account', operation: 'getAll' },
    [{ statusCode: 200, body: { accounts: [] } }], calls));
  assert.equal(calls[0].req.qs.channel, undefined);

  calls = [];
  await new Spaces().execute.call(versionedCtx(2, { resource: 'event', operation: 'getAll', options: { after: 'now', types: ['message.read'], wait: 10 } },
    [{ statusCode: 200, body: { events: [], next_cursor: 'c' } }], calls));
  assert.deepEqual(calls[0].req.qs, { after: 'now', types: 'message.read', wait: 10, limit: 50 });

  calls = [];
  await new Spaces().execute.call(versionedCtx(2, { resource: 'event', operation: 'getAll' },
    [{ statusCode: 200, body: { events: [], next_cursor: 'c' } }], calls));
  assert.deepEqual(calls[0].req.qs, { types: 'message.received', wait: 0, limit: 50 });
});

test('version 2 hides the old top-level fields and version 1 hides Options', () => {
  const v2 = resolved(new Spaces(), 2, { resource: 'event', operation: 'getAll', after: 'stale' });
  assert.equal(v2.after, undefined);
  assert.deepEqual(v2.options, {});
  const v1 = resolved(new Spaces(), 1, { resource: 'event', operation: 'getAll', options: { after: 'x' } });
  assert.equal(v1.options, undefined);
  assert.equal(v1.after, '');
});

function triggerParams(typeVersion, saved) {
  const params = resolved(new SpacesTrigger(), typeVersion, saved);
  return (n, d) => n8nGet(params, n, d);
}

test('trigger: version 1 and version 2 both send the account filter', async () => {
  for (const [v, saved] of [[1, { events: ['message.received'], accountId: 'acc1' }], [2, { events: ['message.received'], options: { accountId: 'acc1' } }]]) {
    const hooks = new SpacesTrigger().webhookMethods.default;
    const calls = [];
    const ctx = hookCtx({}, {}, [{ statusCode: 201, body: { id: 'wh1', secret: 's' } }], calls);
    ctx.getNodeParameter = triggerParams(v, saved);
    await hooks.create.call(ctx);
    assert.equal(calls[0].body.account_id, 'acc1', `version ${v}`);
  }
  const hooks = new SpacesTrigger().webhookMethods.default;
  const calls = [];
  const ctx = hookCtx({}, {}, [{ statusCode: 201, body: { id: 'wh1', secret: 's' } }], calls);
  ctx.getNodeParameter = triggerParams(2, { events: ['message.received'] });
  await hooks.create.call(ctx);
  assert.equal(calls[0].body.account_id, undefined);
});

test('trigger: includeOwn works in version 1 and in Options in version 2', async () => {
  const own = { id: 'evt9', type: 'message.received', data: { message: { is_sender: true } } };
  for (const [v, saved, expected] of [
    [1, { events: ['message.received'], includeOwn: true }, 1],
    [2, { events: ['message.received'], options: { includeOwn: true } }, 1],
    [2, { events: ['message.received'] }, 0],
  ]) {
    const sd = { secret: 'whsec_x', seen: [] };
    const { ctx } = webhookCtx(sd, {}, own);
    ctx.getNodeParameter = triggerParams(v, saved);
    const r = await new SpacesTrigger().webhook.call(ctx);
    assert.equal(r.workflowData.length ? r.workflowData[0].length : 0, expected, `version ${v}`);
  }
});
