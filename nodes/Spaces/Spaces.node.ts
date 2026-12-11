import {
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
	type JsonObject,
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { enc, getAccounts, spacesRequest } from './GenericFunctions';

const EVENT_TYPES = [
	'message.received',
	'conversation.started',
	'comment.received',
	'message.read',
	'message.reaction',
	'message.edited',
	'message.deleted',
	'call.missed',
	'call.rejected',
	'invitation.received',
	'invitation.accepted',
	'follower.new',
	'account.status',
	'account.resting',
	'post.published',
	'post.failed',
	'post.deleted',
];

/** The API answers lists as `chats` or `messages`; `items` is accepted too. */
const listOf = (body: IDataObject, key: string) => ((body[key] ?? body.items ?? []) as IDataObject[]);

/** The channels an account can be filtered by. */
const CHANNELS = [
	{ name: 'All', value: '' },
	{ name: 'Facebook Messenger', value: 'messenger' },
	{ name: 'Instagram', value: 'instagram' },
	{ name: 'LinkedIn', value: 'linkedin' },
	{ name: 'Telegram', value: 'telegram' },
	{ name: 'WhatsApp', value: 'whatsapp' },
];

const AFTER_DESCRIPTION =
	'The next_cursor of the last call, or "now" to skip the backlog. Empty continues from where this key got to.';
const WAIT_DESCRIPTION = 'Wait up to this long for the first event when none is waiting';

/**
 * An optional field. Version 2 keeps it in the Options collection, version 1 at the top level.
 * n8n drops parameters a node version does not show, so each read sees one of the two; the
 * fallbacks are never undefined, so neither read throws.
 */
export function optional<T>(ctx: IExecuteFunctions, name: string, i: number, fallback: T): T {
	const options = (ctx.getNodeParameter('options', i, {}) ?? {}) as IDataObject;
	if (options[name] !== undefined) return options[name] as T;
	return ctx.getNodeParameter(name, i, fallback) as T;
}

const accountField = (show: Record<string, string[]>) => ({
	displayName: 'Account Name or ID',
	name: 'accountId',
	type: 'options' as const,
	typeOptions: { loadOptionsMethod: 'getAccounts' },
	required: true,
	default: '',
	description:
		'The connected account. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	displayOptions: { show },
});

export class Spaces implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Spaces',
		name: 'spaces',
		icon: { light: 'file:spaces.svg', dark: 'file:spaces.dark.svg' },
		group: ['transform'],
		version: [1, 2],
		defaultVersion: 2,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Read and answer Instagram, WhatsApp, LinkedIn, Messenger and Telegram messages',
		defaults: { name: 'Spaces' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'spacesApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Chat', value: 'chat' },
					{ name: 'Event', value: 'event' },
					{ name: 'Message', value: 'message' },
				],
				default: 'message',
			},

			// Operations
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [{ name: 'Get Many', value: 'getAll', action: 'Get many accounts', description: 'List the connected accounts and their status' }],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['chat'] } },
				options: [
					{ name: 'Get Many', value: 'getAll', action: 'Get many chats', description: 'List the conversations of one account, newest first' },
					{ name: 'Start', value: 'start', action: 'Start a chat', description: 'Send the first message to someone who expects to hear from you' },
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['message'] } },
				options: [
					{ name: 'Get Many', value: 'getAll', action: 'Get many messages', description: 'The messages in one conversation, newest first' },
					{ name: 'Reply', value: 'reply', action: 'Reply in a chat', description: 'Reply in a conversation' },
				],
				default: 'reply',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['event'] } },
				options: [{ name: 'Get Many', value: 'getAll', action: 'Get many events', description: 'New messages and events since a cursor' }],
				default: 'getAll',
			},

			// Account
			{
				displayName: 'Channel',
				name: 'channel',
				type: 'options',
				default: '',
				displayOptions: { show: { resource: ['account'], '@version': [1] } },
				options: CHANNELS,
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['account'], '@version': [2] } },
				options: [{ displayName: 'Channel', name: 'channel', type: 'options', default: '', options: CHANNELS }],
			},

			// Chat and message
			accountField({ resource: ['chat', 'message'] }),
			{
				displayName: 'Chat ID',
				name: 'chatId',
				type: 'string',
				required: true,
				default: '',
				description: 'The chat, for example data.chat_id from a Spaces Trigger event',
				displayOptions: { show: { resource: ['message'] } },
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: { show: { resource: ['message'], operation: ['reply'] } },
			},
			{
				displayName: 'Send To',
				name: 'toType',
				type: 'options',
				default: 'username',
				displayOptions: { show: { resource: ['chat'], operation: ['start'] } },
				options: [
					{ name: 'Phone (WhatsApp)', value: 'phone' },
					{ name: 'Username (Instagram, Telegram, LinkedIn)', value: 'username' },
					{ name: 'User ID (Messenger, Telegram)', value: 'user_id' },
				],
			},
			{
				displayName: 'Recipient',
				name: 'to',
				type: 'string',
				required: true,
				default: '',
				placeholder: '+15551234567 or a username',
				description: 'WhatsApp: the phone number in international form. LinkedIn: the public profile ID or profile URL.',
				displayOptions: { show: { resource: ['chat'], operation: ['start'] } },
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: { show: { resource: ['chat'], operation: ['start'] } },
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: { show: { resource: ['chat'], operation: ['getAll'] } },
				options: [
					{ displayName: 'Unread Only', name: 'unread', type: 'boolean', default: false },
					{ displayName: 'Unanswered Only', name: 'unanswered', type: 'boolean', default: false },
					{ displayName: 'Starred Only', name: 'starred', type: 'boolean', default: false },
					{ displayName: 'Tag', name: 'tag', type: 'string', default: '' },
				],
			},

			// Event
			{
				displayName: 'After',
				name: 'after',
				type: 'string',
				default: '',
				description: AFTER_DESCRIPTION,
				displayOptions: { show: { resource: ['event'], '@version': [1] } },
			},
			{
				displayName: 'Event Types',
				name: 'types',
				type: 'multiOptions',
				default: ['message.received'],
				options: EVENT_TYPES.map((t) => ({ name: t, value: t })),
				displayOptions: { show: { resource: ['event'], '@version': [1] } },
			},
			{
				displayName: 'Wait (Seconds)',
				name: 'wait',
				type: 'number',
				typeOptions: { minValue: 0, maxValue: 50 },
				default: 0,
				description: WAIT_DESCRIPTION,
				displayOptions: { show: { resource: ['event'], '@version': [1] } },
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['event'], '@version': [2] } },
				options: [
					{ displayName: 'After', name: 'after', type: 'string', default: '', description: AFTER_DESCRIPTION },
					{
						displayName: 'Event Types',
						name: 'types',
						type: 'multiOptions',
						default: ['message.received'],
						options: EVENT_TYPES.map((t) => ({ name: t, value: t })),
					},
					{
						displayName: 'Wait (Seconds)',
						name: 'wait',
						type: 'number',
						typeOptions: { minValue: 0, maxValue: 50 },
						default: 0,
						description: WAIT_DESCRIPTION,
					},
				],
			},

			// Shared limit
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 200 },
				default: 50,
				description: 'Max number of results to return',
				displayOptions: { show: { operation: ['getAll'] } },
			},
		],
	};

	methods = { loadOptions: { getAccounts } };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const push = (data: IDataObject | IDataObject[]) =>
					out.push(...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(data), { itemData: { item: i } }));

				if (resource === 'account') {
					const { body } = await spacesRequest.call(this, 'GET', '/messaging/accounts', {
						qs: { channel: optional(this, 'channel', i, ''), limit: this.getNodeParameter('limit', i) },
					});
					push((body.accounts as IDataObject[]) ?? []);
					continue;
				}

				if (resource === 'event') {
					const types = optional<string[]>(this, 'types', i, ['message.received']);
					const { body } = await spacesRequest.call(this, 'GET', '/events', {
						qs: {
							after: optional(this, 'after', i, ''),
							types: types.join(','),
							wait: optional(this, 'wait', i, 0),
							limit: this.getNodeParameter('limit', i),
						},
					});
					// One item per event; the cursor rides on each so the next call can continue.
					const events = ((body.events as IDataObject[]) ?? []).map((e) => ({ ...e, next_cursor: body.next_cursor }));
					push(events.length ? events : [{ events: [], next_cursor: body.next_cursor, has_more: body.has_more }]);
					continue;
				}

				const accountId = enc(this.getNodeParameter('accountId', i) as string);

				if (resource === 'chat' && operation === 'getAll') {
					const f = this.getNodeParameter('filters', i, {}) as IDataObject;
					const { body } = await spacesRequest.call(this, 'GET', `/messaging/accounts/${accountId}/chats`, {
						qs: {
							limit: this.getNodeParameter('limit', i),
							unread: f.unread ? 'true' : undefined,
							unanswered: f.unanswered ? 'true' : undefined,
							starred: f.starred ? 'true' : undefined,
							tag: f.tag as string,
						},
					});
					push(listOf(body, 'chats'));
				} else if (resource === 'chat' && operation === 'start') {
					const toType = this.getNodeParameter('toType', i) as string;
					const { statusCode, body } = await spacesRequest.call(this, 'POST', `/messaging/accounts/${accountId}/chats`, {
						body: { to: { [toType]: this.getNodeParameter('to', i) as string }, text: this.getNodeParameter('text', i) as string },
						send: true,
					});
					push({ ...body, held_for_approval: statusCode === 202 });
				} else if (resource === 'message') {
					const chatId = enc(this.getNodeParameter('chatId', i) as string);
					const path = `/messaging/accounts/${accountId}/chats/${chatId}/messages`;
					if (operation === 'getAll') {
						const { body } = await spacesRequest.call(this, 'GET', path, { qs: { limit: this.getNodeParameter('limit', i) } });
						push(listOf(body, 'messages'));
					} else {
						const { statusCode, body } = await spacesRequest.call(this, 'POST', path, {
							body: { text: this.getNodeParameter('text', i) as string },
							send: true,
						});
						push({ ...body, held_for_approval: statusCode === 202 });
					}
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown operation ${resource}.${operation}`, { itemIndex: i });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}
		return [out];
	}
}
