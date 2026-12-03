import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
} from 'n8n-workflow';

type Ctx = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

export const DEFAULT_BASE_URL = 'https://api.spacesos.com/v1';

/** Builds one request to the Spaces API. Exported so tests can check it without a network. */
export function buildRequest(
	baseUrl: string,
	method: IHttpRequestMethods,
	path: string,
	opts: { body?: IDataObject; qs?: IDataObject; idempotencyKey?: string } = {},
): IHttpRequestOptions {
	const qs: IDataObject = {};
	for (const [k, v] of Object.entries(opts.qs ?? {})) if (v !== undefined && v !== '' && v !== null) qs[k] = v;
	const req: IHttpRequestOptions = {
		method,
		url: `${baseUrl.replace(/\/+$/, '')}${path}`,
		qs,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: false,
	};
	if (opts.body) req.body = opts.body;
	if (opts.idempotencyKey) req.headers = { 'Idempotency-Key': opts.idempotencyKey };
	return req;
}

export async function spacesRequest(
	this: Ctx,
	method: IHttpRequestMethods,
	path: string,
	opts: { body?: IDataObject; qs?: IDataObject; send?: boolean } = {},
): Promise<{ statusCode: number; body: IDataObject }> {
	const creds = await this.getCredentials('spacesApi');
	const baseUrl = (creds.baseUrl as string) || DEFAULT_BASE_URL;
	const req = buildRequest(baseUrl, method, path, { ...opts, idempotencyKey: opts.send ? randomUUID() : undefined });
	const res = (await this.helpers.httpRequestWithAuthentication.call(this, 'spacesApi', req)) as {
		statusCode: number;
		body: IDataObject;
	};
	return { statusCode: res.statusCode, body: res.body ?? {} };
}

export const enc = (s: string) => encodeURIComponent(s);

export async function getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
	const { body } = await spacesRequest.call(this, 'GET', '/messaging/accounts', { qs: { limit: 100 } });
	const accounts = ((body.accounts ?? body.data ?? []) as IDataObject[]);
	return accounts.map((a) => ({
		name: `${a.name ?? a.username ?? a.id} (${a.channel ?? a.provider ?? 'account'})`,
		value: a.id as string,
	}));
}

/**
 * Checks a Spaces webhook signature.
 * Header Spacesos-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the secret>.
 * Deliveries more than 5 minutes from now are refused, so an old one cannot be replayed.
 */
export function verifySignature(header: string | undefined, rawBody: string, secret: string, nowMs = Date.now()): boolean {
	const parts: Record<string, string> = {};
	for (const p of String(header ?? '').split(',')) {
		const i = p.indexOf('=');
		if (i > 0) parts[p.slice(0, i).trim()] = p.slice(i + 1).trim();
	}
	const t = Number(parts.t);
	if (!t || !parts.v1 || !/^[0-9a-f]+$/i.test(parts.v1)) return false;
	if (Math.abs(nowMs / 1000 - t) > 300) return false;
	const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex'), 'hex');
	const given = Buffer.from(parts.v1, 'hex');
	return expected.length === given.length && timingSafeEqual(expected, given);
}
