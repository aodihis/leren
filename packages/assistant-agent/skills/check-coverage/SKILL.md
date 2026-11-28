---
name: check-coverage
description: Suggests realistic incoming messages and checks which of them the playbooks cover. Use it when the user asks what people may write, what is missing from their playbooks, or whether a message would be answered.
---

# Check coverage

1. Suggest realistic incoming messages in the way a colleague, client or manager would phrase them. Do not write only questions: include at least one statement or request, such as "I want my money back for order 123" or "Please send me the invoice". When the user gives the messages, use theirs.
2. Check each message with `search_playbooks`, all in the same turn.
3. `search_playbooks` ignores playbooks that are disabled or expired. For each message that is not covered, check `list_playbooks` for a disabled or expired playbook on the same topic, and say that it exists but is not usable.
4. Say which messages are covered and which are not. Describe the result as what the search finds, not as a guarantee of how a reply will be written.
