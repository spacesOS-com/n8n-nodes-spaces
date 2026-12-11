import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { enc, getAccounts, spacesRequest, verifySignature } from '../Spaces/GenericFunctions';

const EVENTS = [
	{ name: 'Message Received', value: 'message.received' },
	{ name: 'Comment Received', value: 'comment.received' },
	{ name: 'Message Read', value: 'message.read' },
	{ name: 'Message Reaction', value: 'message.reaction' },
	{ name: 'Message Edited', value: 'message.edited' },
	{ name: 'Message Deleted', value: 'message.deleted' },
	{ name: 'Call Missed (WhatsApp)', value: 'call.missed' },
	{ name: 'Call Rejected (WhatsApp)', value: 'call.rejected' },
	{ name: 'Invitation Received (LinkedIn)', value: 'invitation.received' },
	{ name: 'Invitation Accepted (LinkedIn)', value: 'invitation.accepted' },
	{ name: 'New Follower', value: 'follower.new' },
	{ name: 'Account Status Changed', value: 'account.status' },
	{ name: 'Account Resting', value: 'account.resting' },
];

/** How many event ids to remember, to skip a delivery that is retried. */
const SEEN_MAX = 200;

const INCLUDE_OWN_DESCRIPTION = 'Whether to also start on messages the account itself sent (for example your own replies)';

type ParameterReader = { getNodeParameter(name: string, fallback?: unknown): unknown };

/**
 * An optional field. Version 2 keeps it in the Options collection, version 1 at the top level.
 * n8n drops parameters a node version does not show, so each read sees one of the two; the
 * fallbacks are never undefined, so neither read throws.
 */
export function optional<T>(ctx: ParameterReader, name: string, fallback: T): T {
	const options = (ctx.getNodeParameter('options', {}) ?? {}) as IDataObject;
	if (options[name] !== undefined) return options[name] as T;
	return ctx.getNodeParameter(name, fallback) as T;
}

export class SpacesTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Spaces Trigger',
		name: 'spacesTrigger',
		icon: { light: 'file:spaces.svg', dark: 'file:spaces.dark.svg' },
		group: ['trigger'],
		version: [1, 2],
		defaultVersion: 2,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a message, comment or account event arrives in Spaces',
		defaults: { name: 'Spaces Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'spacesApi', required: true }],
		webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }],
		properties: [
			{
				displayName:
					'Spaces sends events only to a public https address. On a self-hosted n8n without one, use the Spaces node with Event: Get Many on a schedule instead.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['message.received'],
				options: EVENTS,
			},
			{
				displayName: 'Account Name or ID',
				name: 'accountId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getAccounts' },
				default: '',
				description:
					'Only this account\'s events. Leave empty for every account the key can read. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: { show: { '@version': [1] } },
			},
			{
				displayName: 'Include My Own Messages',
				name: 'includeOwn',
				type: 'boolean',
				default: false,
				description: INCLUDE_OWN_DESCRIPTION,
				displayOptions: { show: { '@version': [1] } },
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { '@version': [2] } },
				options: [
					{
						displayName: 'Account Name or ID',
						name: 'accountId',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getAccounts' },
						default: '',
						description:
							'Only this account\'s events. Leave empty for every account the key can read. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
					{
						displayName: 'Include My Own Messages',
						name: 'includeOwn',
						type: 'boolean',
						default: false,
						description: INCLUDE_OWN_DESCRIPTION,
					},
				],
			},
		],
	};

	methods = { loadOptions: { getAccounts } };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (!data.webhookId) return false;
				try {
					const { body } = await spacesRequest.call(this, 'GET', '/events/webhooks');
					const hooks = (body.webhooks as IDataObject[]) ?? [];
					const url = this.getNodeWebhookUrl('default');
					if (hooks.some((h) => h.id === data.webhookId && h.url === url)) return true;
				} catch (error) {
					// The list could not be read: register a new webhook rather than risk having none.
					this.logger.warn(`Spaces Trigger: could not list webhooks, registering a new one (${(error as Error).message})`);
				}
				delete data.webhookId;
				delete data.secret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') as string;
				if (!url.startsWith('https://')) {
					throw new NodeOperationError(
						this.getNode(),
						'Spaces sends events only to a public https address, and this n8n webhook URL is not one. Set WEBHOOK_URL for n8n, or use the Spaces node with Event: Get Many on a schedule.',
					);
				}
				const accountId = optional(this, 'accountId', '');
				const { body } = await spacesRequest.call(this, 'POST', '/events/webhooks', {
					body: { url, events: this.getNodeParameter('events') as string[], ...(accountId ? { account_id: accountId } : {}) },
				});
				if (!body.id || !body.secret) throw new NodeOperationError(this.getNode(), 'Spaces did not return a webhook id and secret');
				const data = this.getWorkflowStaticData('node');
				data.webhookId = body.id;
				data.secret = body.secret;
				data.seen = [];
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node');
				if (data.webhookId) {
					try {
						await spacesRequest.call(this, 'DELETE', `/events/webhooks/${enc(data.webhookId as string)}`);
					} catch (error) {
						// Usually the webhook is already gone. Spaces also turns a webhook off after 50 failed deliveries.
						this.logger.warn(`Spaces Trigger: could not remove webhook ${data.webhookId as string} (${(error as Error).message})`);
					}
				}
				delete data.webhookId;
				delete data.secret;
				delete data.seen;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject() as unknown as { rawBody?: Buffer; body: unknown };
		const headers = this.getHeaderData() as Record<string, string | undefined>;
		const data = this.getWorkflowStaticData('node');
		const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);

		if (!data.secret || !verifySignature(headers['spacesos-signature'], raw, data.secret as string)) {
			const res = this.getResponseObject();
			res.status(401).send('bad signature').end();
			return { noWebhookResponse: true };
		}

		const event = this.getBodyData() as IDataObject;
		const id = (headers['spacesos-event-id'] as string) || (event.id as string);
		const seen = (data.seen as string[]) ?? [];
		if (id && seen.includes(id)) return { workflowData: [] }; // a retry of an event already handled
		if (id) data.seen = [...seen, id].slice(-SEEN_MAX);

		const message = (event.data as IDataObject | undefined)?.message as IDataObject | undefined;
		if (event.type === 'message.received' && message?.is_sender && !optional(this, 'includeOwn', false)) {
			return { workflowData: [] };
		}
		return { workflowData: [this.helpers.returnJsonArray([event])] };
	}
}
