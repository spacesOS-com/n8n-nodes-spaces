# n8n-nodes-spaces

n8n nodes for [Spaces](https://www.spacesos.com). Your workflows and AI agents can read and answer Instagram, WhatsApp, LinkedIn, Facebook Messenger and Telegram messages from the accounts the business already uses. Spaces paces every action inside each platform's limits and warms new accounts up, which lowers the risk of a restriction; it cannot guarantee a platform will never restrict an account. Limits: https://www.spacesos.com/limits

[Installation](#installation) · [Nodes](#nodes) · [Credentials](#credentials) · [Example](#example) · [Compatibility](#compatibility)

## Installation

In n8n, go to **Settings**, **Community nodes**, **Install**, and enter `n8n-nodes-spaces`. See the [n8n guide to community nodes](https://docs.n8n.io/integrations/community-nodes/installation-and-management).

## Nodes

### Spaces

| Resource | Operations |
|---|---|
| Account | Get Many: the connected accounts and their status |
| Chat | Get Many (filters: unread, unanswered, starred, tag), Start: the first message to someone who expects to hear from you |
| Message | Get Many: the messages in one chat, Reply: answer in a chat |
| Event | Get Many: new messages and events since a cursor, for workflows without a public URL |

Replies and new chats are sent at most once, even when n8n retries. When the owner has turned on approvals, the result has `held_for_approval: true` and the message waits in the Spaces inbox.

Optional fields sit under **Options**: Channel for Account, and After, Event Types and Wait for Event. Workflows built with version 1 of the node keep their settings where they were.

The node also works as a tool for the n8n AI Agent. For the full set of Spaces tools in an agent, add the **MCP Client Tool** node with `https://api.spacesos.com/mcp` and Bearer auth.

### Spaces Trigger

The trigger starts a workflow when a message, comment, LinkedIn invitation, missed WhatsApp call or account status change arrives. When the workflow is activated, it registers its own webhook with Spaces, and it removes the webhook again when the workflow is deactivated. Every delivery has its signature checked, and a repeated delivery of the same event starts the workflow only once. Messages the account sent itself are skipped unless you turn on **Include My Own Messages** under **Options**.

Spaces sends events only to a public https address. On a self-hosted n8n without one, run the Spaces node with **Event: Get Many** on a schedule instead.

## Credentials

Create an API key at [app.spacesos.com](https://app.spacesos.com) under Settings, API keys. In n8n, add a **Spaces API** credential and paste the key. The key decides which accounts the workflow can read and what it can do.

## Example

Spaces Trigger (Message Received) → AI Agent (any chat model, plus the Spaces node as a tool) → Spaces: Message Reply with `{{ $json.account_id }}` and `{{ $json.data.chat_id }}`.

Ready-made workflows that use only built-in n8n nodes are in [spacesOS-com/spaces-mcp](https://github.com/spacesOS-com/spaces-mcp/tree/main/n8n).

## Compatibility

Tested with n8n 2.50. The nodes have no runtime dependencies.

## Resources

- [Spaces guide for agents](https://www.spacesos.com/llms.txt)
- [REST API (OpenAPI)](https://www.spacesos.com/openapi.json)
- [n8n community nodes](https://docs.n8n.io/integrations)

## License

MIT

## Releasing

Raise `version` in `package.json` and add a line to `CHANGELOG.md`. Then publish a GitHub release tagged `v<version>`. The **Publish to npm** workflow lints, tests and publishes the package with npm provenance. No npm token is stored in the repository.
