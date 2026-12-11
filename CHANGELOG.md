# Changelog

## 0.1.3

- Spaces node version 2: Channel (Account) and After, Event Types and Wait (Event) moved into an Options collection.
- Spaces Trigger version 2: Account and Include My Own Messages moved into an Options collection.
- Workflows that use version 1 of either node keep working with their saved settings. New nodes use version 2.
- README: clearer wording on platform limits, with a link to spacesos.com/limits.

## 0.1.2

- Chat: Get Many and Message: Get Many now return the chats and messages. Before, they returned an empty list.

## 0.1.1

- Published from GitHub Actions with npm provenance.
- Light and dark icons.
- Errors from Spaces show as n8n API errors, with the reason Spaces gave.

## 0.1.0

- Spaces node: accounts, chats, messages and events.
- Spaces Trigger: starts a workflow on new messages, comments and account events, with signature checks.
