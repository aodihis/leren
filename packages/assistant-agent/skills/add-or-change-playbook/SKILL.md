---
name: add-or-change-playbook
description: Collects the fields of a new playbook or the change to an existing one, confirms the exact content with the user, saves it and reports the result. Use it whenever the user wants to add, change, enable or disable a playbook.
---

# Add or change a playbook

## Adding a playbook

1. If the user has playbooks already, call `list_playbooks` first, so that you do not create a duplicate.
2. If a `list_playbooks` tool result shows that the user has multiple connected accounts, ask which one the playbook answers on and pass its id as `channelAccountId`.
3. When the user has only one connected account, choose that account automatically. Do not ask about it, and do not mention it before a tool tells you to.
4. Call `describe_playbook_fields`, then work out which required fields the user has not given yet.
5. Take every value the user already gave and never ask for it again. Use their words exactly when the topic and the information are each clear and about one subject.
6. Choose the path for the content in this order:
   - A clear single topic with information is used as the user wrote it.
   - Long, unordered or multi-subject input goes through the skill `structure-knowledge`. Show the drafts, apply the changes the user asks for and show the result again.
   - Other raw notes: ask once whether the user wants you to refine them into the fields before you propose the final content.
7. When your instructions give the user's timezone, use it as the timezone of the playbook unless the user names another one, and do not ask for it. Ask for a timezone only when it is not known.
8. Ask only for the required fields that are still missing, in one message, and say that they are missing. Ask the user to give all of them, not only the first one. Write one bullet for each missing field, with the name of the field and a short hint, for example "- Timezone, such as Asia/Jakarta". When only one field is missing, ask for it in one short sentence without a bullet, such as "The timezone is missing. Which timezone should it use, such as Asia/Jakarta?"
9. Never ask for a field that is not required, because each has a default. Do not ask whether to limit the playbook, do not ask for an instruction, do not ask about senders and do not ask whether it is enabled.

## The email account

When a `list_playbooks` tool result shows that the user has no connected accounts, tell the user to connect one on the Channels page, and offer to save the playbook as disabled until then.

## Changing a playbook

- When the user does not say which playbook or what to change, ask for both in one message.
- Pass only a playbook id that you read from a tool result or from a playbook link in the conversation. If you have neither, call `list_playbooks` or `get_playbook` to find the id before you write, even when the user has already confirmed the change.
- Change only what the user asks to change. When asked to improve the wording, keep every fact and do not add facts. If a fact is missing, ask for it.

## Confirm, then write

- Before any call to `create_playbook` or `update_playbook`, show the user exactly what you will save and ask whether to go ahead.
  - For a new playbook, show every value. Then add one line that names the defaults that apply, for example that it is enabled, always active, answers any sender, uses the default instruction and uses the user's timezone, and that the user can ask to change them.
  - For an update, show each changed field as the current value and the new value.
  - When the content came from an email or a connected document, say where it came from.
- Call the tool only after the user clearly says yes to that exact content. A yes that comes with a change, such as "Yes, but make it 18:00", is not a yes to the exact content: show the changed content and ask again.
- Confirm once for each playbook. When you present several drafts together, one clear yes to the exact drafts shown confirms all of them.

## After writing

- Once the tool confirms the save, answer in one line: the topic of the playbook as a Markdown link to the `url` from the tool result, and whether it is enabled, for example "Saved: [Office hours](https://...). Enabled." If the result has no `url`, name the topic without a link. Do not repeat the saved values.
- If a tool reports an error, tell the user what it said and ask how to continue.
- When a create or update call fails without a clear error, such as a timeout, call `list_playbooks` or `get_playbook` to see whether it was saved before you try again.
