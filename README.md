# career-ops-plugin-contacts

Local-first contact, recruiter, and referral CRM plugin for [career-ops](https://github.com/career-ops-hq/career-ops).

## What it does

- Reads and updates `{DATA_ROOT}/data/contacts.tsv` in core's exact 9-column headerless TSV schema (`# name\tcompany\ttype\ttitle\tphone\temail\tlinkedin\ttracker\tnotes`), preserving `#` comments, `phone`, `tracker#`, and formula escaping cleanly for `contacts.mjs`, `contact-lookup.mjs`, and `contact-extract.mjs`.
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
node data/.plugins/installed/contacts/cli.mjs add --name "Alex Example" --company "Acme" --type hiring-manager --title "Engineering Manager"
node data/.plugins/installed/contacts/cli.mjs list --json
node data/.plugins/installed/contacts/cli.mjs update --id c-1 --type internal-referral --tracker 12
node data/.plugins/installed/contacts/cli.mjs draft --id c-1 --role "Staff Engineer"
```

## License

MIT
