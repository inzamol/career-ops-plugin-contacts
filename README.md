# career-ops-plugin-contacts

Local-first contact, recruiter, and referral CRM plugin for [career-ops](https://github.com/career-ops-hq/career-ops).

## What it does

- Stores recruiter, hiring-manager, and referral contacts in `{DATA_ROOT}/data/contacts-crm.tsv` via atomic TSV writes (separate from the core 9-column `{DATA_ROOT}/data/contacts.tsv` phonebook).
- Reports counts from a user-exported `{DATA_ROOT}/data/Connections.csv` if present (never scrapes or logs into LinkedIn).
- Matches saved contacts against your tracker applications via `node plugins.mjs run contacts export`.
- Prints editable outreach drafts (`humanInTheLoop: true`) without ever sending emails or messages automatically.

## Install & Usage

```bash
# Install from career-ops registry once listed (or pass --repo URL)
node plugins.mjs add contacts
node plugins.mjs enable contacts --confirm
node plugins.mjs run contacts
node plugins.mjs run contacts export --dry-run

# CLI helper (from your career-ops root)
node data/.plugins/installed/contacts/cli.mjs --help
node data/.plugins/installed/contacts/cli.mjs add --name "Alex Example" --company "Acme" --role "Engineering Manager"
node data/.plugins/installed/contacts/cli.mjs list --json
node data/.plugins/installed/contacts/cli.mjs status --id c-1 --status contacted
node data/.plugins/installed/contacts/cli.mjs draft --id c-1 --role "Staff Engineer"
```

## License

MIT
