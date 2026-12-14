# Asylum Skatepark — Shopify + Smartwaiver integration

This is the base backend you can install now. It is deliberately ready for the
Smartwaiver custom-field GUIDs to be added later.

## Stack

- Node 20+
- TypeScript
- Express
- Prisma + SQLite for development
- Shopify Admin GraphQL API
- Smartwaiver API v4

## Install

    npm install
    cp .env.example .env
    npx prisma generate
    npx prisma migrate dev --name init
    npm run dev

Fill `.env` with:

- `SHOPIFY_STORE_DOMAIN`
- `SHOPIFY_ADMIN_ACCESS_TOKEN`
- `SMARTWAIVER_API_KEY`
- `APP_BASE_URL`
- `INTEGRATION_SECRET`

The Smartwaiver template is already set to:

`6192c4818026c`

## Get the Smartwaiver GUIDs later

Run:

    npm run smartwaiver:template

That calls Smartwaiver's template endpoint with `customFields=true`.

When you find the Relationship field GUID, set:

    SMARTWAIVER_GUARDIAN_RELATIONSHIP_GUID=THE_GUID

If more custom fields exist, add them to:

    SMARTWAIVER_CUSTOM_WAIVER_FIELDS_JSON={}

## Configure Smartwaiver webhook

After the server is publicly reachable over HTTPS:

    npm run smartwaiver:webhook

It configures:

    https://YOUR_DOMAIN/webhooks/smartwaiver

## Create a prefilled waiver

`POST /api/waiver/create`

Header:

`x-integration-secret: YOUR_INTEGRATION_SECRET`

Example body:

```json
{
  "shopifyOrderGid": "gid://shopify/Order/1234567890",
  "shopifyOrderNumericId": "1234567890",
  "guardian": {
    "firstName": "David",
    "middleName": "Andrew",
    "lastName": "Dobrzanski",
    "email": "example@example.com",
    "phone": "971-555-1234",
    "dob": "1986-08-22",
    "relationship": "Father",
    "emergencyContact": {
      "firstName": "Jane",
      "lastName": "Doe",
      "phone": "503-555-1234"
    },
    "driversLicense": {
      "number": "REPLACE_ME",
      "state": "OR"
    }
  },
  "minors": [
    {
      "firstName": "Karver",
      "middleName": "V",
      "lastName": "Dobrzanski",
      "phone": "971-555-1234",
      "dob": "2015-07-14",
      "address": {
        "line1": "123 Main Street",
        "line2": "",
        "country": "United States",
        "city": "Portland",
        "state": "Oregon",
        "postalCode": "97233"
      }
    }
  ]
}
```

The response contains `waiverUrl`. Redirect the customer to that URL.

## Webhook flow

Smartwaiver sends a webhook to:

`POST /webhooks/smartwaiver`

The server immediately returns HTTP 200 and then retrieves the completed waiver
from Smartwaiver. It matches the waiver using `external_id`, then updates Shopify
order metafields:

- `waiver.status`
- `waiver.smartwaiver_id`
- `waiver.template_id`
- `waiver.signed_at`
- `waiver.expiration_date`

## Important production note

The included `x-integration-secret` is for backend-to-backend testing only.
Do not expose it in Liquid or browser JavaScript.

For the production customer experience, use a Shopify Customer Account UI
Extension or authenticated Shopify App Proxy to call this backend. Shopify's
current APIs support authenticated customer-account extensions and app-proxy
requests.

## Privacy

Do not store driver's license numbers, signatures, or the entire signed waiver
in Shopify unless there is a specific business/legal requirement. Keep the legal
waiver in Smartwaiver and store only the relationship/status identifiers in Shopify.

## Production hardening

Before launch:

1. Move SQLite to PostgreSQL.
2. Put the app behind HTTPS.
3. Store secrets in a managed secret store.
4. Use proper Shopify app/customer-account authentication.
5. Add webhook deduplication and retries.
6. Add monitoring/error reporting.
7. Avoid logging DOBs, driver's license numbers, signatures, or full waiver data.
