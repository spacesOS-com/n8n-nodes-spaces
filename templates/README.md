# Workflow templates for n8n-nodes-spaces

Three n8n workflows for agencies and teams building AI agents on top of Spaces. Each one uses the community node package `n8n-nodes-spaces` together with built-in n8n nodes.

Status of every template: **Built for n8n-nodes-spaces 0.1.3, not yet run in n8n.** The JSON has been checked against the node source in this repository, but no template has been imported and run yet.

To import a template, open n8n, create a new workflow, open the menu and choose **Import from File**, or paste the JSON onto the canvas. Credentials are left empty in every file.

## Before you start

- Install `n8n-nodes-spaces` under **Settings**, **Community nodes**, **Install**.
- Create a Spaces API key at app.spacesos.com under **Settings**, **API keys**, and add it in n8n as a **Spaces API** credential. The key decides which accounts a workflow can read and what it can do.
- Connect the accounts in Spaces first. WhatsApp is linked by scanning a QR code with the phone, like WhatsApp Web.
- Spaces paces sends inside each platform's limits, which lowers the risk of a restriction. Platforms can still restrict accounts and WhatsApp numbers, so keep reply volumes close to what a person would send. Limits: https://www.spacesos.com/limits
- The Spaces Trigger needs n8n to have a public https address. Without one, use the Spaces node with **Event: Get Many** on a schedule.
- Templates 1 and 2 attach the Spaces node to the AI Agent as a tool. On self-hosted n8n, community nodes can only be used as tools when `N8N_COMMUNITY_PACKAGES_ALLOW_TOOL_USAGE=true` is set. If you cannot set it, delete the **Read chat history** tool node; the rest of the workflow still runs.
- If approvals are turned on in Spaces, a reply from n8n waits in the Spaces inbox and the node output has `held_for_approval: true`.

## 1. Answer DMs on every channel with an AI agent

File: `multichannel-dm-agent.json`

A new message on any connected Instagram, WhatsApp, LinkedIn, Facebook Messenger or Telegram account starts the workflow. Messages the account sent itself are skipped, and messages without text (for example a photo alone) stop at the **Has text?** check. An AI Agent reads the message, can look up the last 20 messages of the same chat through the Spaces node attached as a tool, and writes one reply. The **Reply in chat** node sends that reply to the same chat on the same account.

Setup:

1. Import the file and open **Spaces Trigger**. Add your Spaces API credential. Leave **Options**, **Account** empty to answer on every account the key can read, or pick one account.
2. Add the same credential to **Read chat history** and **Reply in chat**.
3. Add an OpenAI credential to **OpenAI Chat Model**, or replace it with another chat model node.
4. Edit the system message in **AI Agent**: your business facts, tone, and what the agent must not promise.
5. Test with a message from a second account you own, then activate the workflow. The trigger registers its webhook with Spaces when the workflow is activated and removes it when you deactivate it.

Gallery submission text:

> **Answer Instagram, WhatsApp, LinkedIn, Messenger and Telegram DMs with an AI agent**
>
> This workflow answers direct messages on the accounts a business already uses, through Spaces. A Spaces Trigger starts the run on each new message, an AI Agent writes the reply, and the Spaces node sends it in the same chat. The agent can read the earlier messages of the chat through the Spaces node attached as a tool.
>
> Requires the community node package `n8n-nodes-spaces` (built for version 0.1.3), a Spaces API key, and a chat model credential. WhatsApp accounts are linked in Spaces by QR code. Spaces paces sends inside platform limits, but platforms can still restrict accounts and numbers, so start with low volumes. Setup steps are in the sticky note.

## 2. Draft LinkedIn replies with AI, send after a person approves

File: `linkedin-reply-with-approval.json`

A new message on your LinkedIn account starts the workflow. An AI Agent drafts a reply, using the chat history tool for context. The **Ask for approval** node emails the incoming message and the draft to a reviewer with Approve and Decline buttons, using n8n's Send and Wait for Response operation, and the run waits there. Approve sends the draft in the same LinkedIn chat. Decline ends the run and nothing is sent.

Setup:

1. Import the file and add your Spaces API credential to **Spaces Trigger**, **Read chat history** and **Send LinkedIn reply**.
2. In **Spaces Trigger**, open **Options**, **Account** and pick the LinkedIn account. This is what limits the workflow to LinkedIn; left empty, every account the key can read starts it.
3. Add an OpenAI credential to **OpenAI Chat Model**.
4. In **Ask for approval**, add an SMTP credential and fill in the sender and recipient addresses. You can swap this node for the Slack, Gmail or Microsoft Teams node with the same Send and Wait for Response operation.
5. To let the reviewer change the text before it goes, set **Response Type** to **Custom Form** with a text field, and point the text of **Send LinkedIn reply** at that field.
6. Test with a message from another LinkedIn account you own, then activate.

Gallery submission text:

> **Draft LinkedIn DM replies with AI and send them after email approval**
>
> For agencies and teams that answer LinkedIn messages for a client or a founder. A Spaces Trigger starts the run on each new LinkedIn message, an AI Agent drafts a reply with the chat history as context, and a person approves or declines it by email before anything is sent. Approved replies go out in the same LinkedIn chat through the Spaces node.
>
> Requires the community node package `n8n-nodes-spaces` (built for version 0.1.3), a Spaces API key with the LinkedIn account connected, a chat model credential and an SMTP credential. Setup steps are in the sticky notes.

## 3. Daily digest of unanswered DMs across client accounts

File: `agency-client-inbox-digest.json`

Every morning the workflow lists the connected accounts, then up to 50 unanswered chats on each account. It adds the account name and channel to each chat, combines them into one list, and a Basic LLM Chain writes a short digest grouped by account with anything urgent first. The digest is emailed to you. Nothing is sent to customers, and no public URL is needed.

Setup:

1. Import the file and add your Spaces API credential to **Get connected accounts** and **Get unanswered chats**. For one digest per client, use one Spaces workspace and API key per client and one copy of the workflow per key.
2. Add an OpenAI credential to **OpenAI Chat Model**.
3. In **Send digest**, add an SMTP credential and fill in **From Email** and **To Email**.
4. Change the hour in **Every morning** if 8:00 does not suit. The time follows the workflow's time zone setting.
5. Run it once by hand to check the email, then activate. On a day with no unanswered chats, no email is sent.

Gallery submission text:

> **Daily email digest of unanswered DMs across client accounts**
>
> For agencies that look after Instagram, WhatsApp, LinkedIn, Messenger and Telegram inboxes for several clients. Each morning the workflow reads the unanswered chats on every account connected to a Spaces workspace, has an AI model summarise them by account, and emails the digest to the team. It only reads; it sends nothing to customers.
>
> Requires the community node package `n8n-nodes-spaces` (built for version 0.1.3), a Spaces API key, a chat model credential and an SMTP credential. Setup steps are in the sticky notes.

## Node versions used

| Node | Type | Version |
|---|---|---|
| Spaces Trigger | `n8n-nodes-spaces.spacesTrigger` | 2 |
| Spaces | `n8n-nodes-spaces.spaces` | 2 |
| Spaces as an agent tool | `n8n-nodes-spaces.spacesTool` | 2 |
| AI Agent | `@n8n/n8n-nodes-langchain.agent` | 2.2 |
| Basic LLM Chain | `@n8n/n8n-nodes-langchain.chainLlm` | 1.5 |
| OpenAI Chat Model | `@n8n/n8n-nodes-langchain.lmChatOpenAi` | 1.2 |
| Send Email | `n8n-nodes-base.emailSend` | 2.1 |
| If | `n8n-nodes-base.if` | 2.2 |
| Edit Fields | `n8n-nodes-base.set` | 3.4 |
| Aggregate | `n8n-nodes-base.aggregate` | 1 |
| Schedule Trigger | `n8n-nodes-base.scheduleTrigger` | 1.2 |

Before submitting to the n8n template gallery, check n8n's current rules for templates that use community nodes.
