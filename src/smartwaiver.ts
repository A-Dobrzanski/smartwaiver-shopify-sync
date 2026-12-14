import { config } from "./config.js";
import type { CreateWaiverInput } from "./types.js";

const BASE_URL = "https://api.smartwaiver.com";

async function request(
  path: string,
  init: RequestInit = {}
): Promise<any> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.SMARTWAIVER_API_KEY}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init.headers ?? {})
    }
  });

  const text = await response.text();

  let body: any;

  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }

  if (!response.ok) {
    throw new Error(
      body?.message ||
      `Smartwaiver API error ${response.status}`
    );
  }

  return body;
}

export async function getTemplate() {
  return request(
    `/v4/templates/${encodeURIComponent(
      config.SMARTWAIVER_TEMPLATE_ID
    )}?customFields=true`
  );
}

export function buildPrefillPayload(
  input: CreateWaiverInput
) {
  if (!input.minors.length) {
    throw new Error(
      "At least one minor is required."
    );
  }

  const minor = input.minors[0];
  const guardian = input.guardian;

  /*
   * Guardian custom fields are keyed by Smartwaiver GUID.
   * "Relationship" is itself a custom field on this
   * template (see FIELD-MAP.md) — Smartwaiver's prefill API
   * doesn't accept a plain `relationship` string, so it has
   * to be sent as { [GUID]: value } like any other custom
   * field. If the GUID hasn't been configured yet, we skip
   * it rather than sending a value Smartwaiver won't
   * recognize.
   */
  const guardianCustomFields: Record<string, string> = {
    ...(input.customGuardianFields ?? {})
  };

  if (
    guardian.relationship &&
    config.SMARTWAIVER_GUARDIAN_RELATIONSHIP_GUID
  ) {
    guardianCustomFields[
      config.SMARTWAIVER_GUARDIAN_RELATIONSHIP_GUID
    ] = guardian.relationship;
  } else if (
    guardian.relationship &&
    !config.SMARTWAIVER_GUARDIAN_RELATIONSHIP_GUID
  ) {
    console.warn(
      "Guardian relationship was provided but SMARTWAIVER_GUARDIAN_RELATIONSHIP_GUID is not configured — relationship will not be sent to Smartwaiver."
    );
  }

  const payload: Record<string, any> = {
    /*
     * Smartwaiver requires this for a minor waiver.
     */
    adult: false,

    /*
     * How long the generated prefill URL remains valid.
     */
    expiration:
      config.SMARTWAIVER_PREFILL_EXPIRATION_SECONDS,

    /*
     * Customer can review/change prefilled values.
     * We intentionally leave this false because DOB
     * cannot be locked by Smartwaiver anyway.
     */
    lockdownPrefill: false,

    /*
     * This is the Shopify <-> Smartwaiver correlation key.
     */
    external_id: input.shopifyOrderNumericId
      ? `shopify_${input.shopifyOrderNumericId}`
      : `shopify_${input.shopifyOrderGid
          .replace(/[^A-Za-z0-9_]/g, "_")}`,

    /*
     * Minor / participant.
     */
   participants: input.minors.map((person) => ({
  firstName: person.firstName,

  ...(person.middleName
    ? { middleName: person.middleName }
    : {}),

  lastName: person.lastName,

  ...(person.phone
    ? { phone: person.phone }
    : {}),

  ...(person.dob
    ? { dob: person.dob }
    : {}),

  ...(Object.keys(
    input.customParticipantFields ?? {}
  ).length
    ? {
        customFields:
          input.customParticipantFields
      }
    : {})
})),

    /*
     * Parent / guardian.
     */
    guardian: {
  firstName: guardian.firstName,

  ...(guardian.middleName
    ? { middleName: guardian.middleName }
    : {}),

  lastName: guardian.lastName,

  ...(guardian.phone
    ? { phone: guardian.phone }
    : {}),

  ...(guardian.dob
    ? { dob: guardian.dob }
    : {}),

  ...(Object.keys(
    guardianCustomFields
  ).length
    ? {
        customFields:
          guardianCustomFields
      }
    : {})
},

    /*
     * Address.
     *
     * Smartwaiver's prefill API represents the address
     * at the waiver level rather than inside each
     * participant.
     */
    ...(minor.address?.line1
      ? {
          addressLineOne:
            minor.address.line1
        }
      : {}),

    ...(minor.address?.line2
      ? {
          addressLineTwo:
            minor.address.line2
        }
      : {}),

    ...(minor.address?.country
      ? {
          addressCountry:
            minor.address.country
        }
      : {}),

    ...(minor.address?.city
      ? {
          addressCity:
            minor.address.city
        }
      : {}),

    ...(minor.address?.state
      ? {
          addressState:
            minor.address.state
        }
      : {}),

    ...(minor.address?.postalCode
      ? {
          addressZip:
            minor.address.postalCode
        }
      : {}),

    /*
     * Guardian email.
     */
    ...(guardian.email
      ? {
          email: guardian.email
        }
      : {}),

    /*
     * Emergency contact.
     */
    ...(guardian.emergencyContact?.firstName
      ? {
          emergencyContactFirstName:
            guardian.emergencyContact.firstName
        }
      : {}),

    ...(guardian.emergencyContact?.lastName
      ? {
          emergencyContactLastName:
            guardian.emergencyContact.lastName
        }
      : {}),

    ...(guardian.emergencyContact?.phone
      ? {
          emergencyContactPhone:
            guardian.emergencyContact.phone
        }
      : {}),

    /*
     * Parent/guardian driver's license.
     */
    ...(guardian.driversLicense?.number
      ? {
          driversLicenseNumber:
            guardian.driversLicense.number
        }
      : {}),

    ...(guardian.driversLicense?.state
      ? {
          driversLicenseState:
            guardian.driversLicense.state
        }
      : {}),

      ...(Object.keys(
  input.customWaiverFields ?? {}
).length
  ? {
      customWaiverFields:
        input.customWaiverFields
    }
  : {})
  };

  return payload;
}

export async function createPrefill(
  input: CreateWaiverInput
) {
  const payload =
    buildPrefillPayload(input);

  console.log(
    "Creating Smartwaiver prefill:",
    JSON.stringify(
      {
        ...payload,
        guardian: {
          ...payload.guardian,
          dob: "[REDACTED]"
        }
      },
      null,
      2
    )
  );

  return request(
    `/v4/templates/${encodeURIComponent(
      config.SMARTWAIVER_TEMPLATE_ID
    )}/prefill`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
}

export async function getSignedWaiver(
  waiverId: string
) {
  return request(
    `/v4/waivers/${encodeURIComponent(
      waiverId
    )}`
  );
}

export async function findSignedWaiver(
  externalId: string
) {
  return request(
    `/v4/waivers?external_id=${encodeURIComponent(
      externalId
    )}&templateId=${encodeURIComponent(
      config.SMARTWAIVER_TEMPLATE_ID
    )}&limit=20`
  );
}

export async function configureWebhook(
  endpoint: string
) {
  return request(
    "/v4/webhooks/configure",
    {
      method: "PUT",
      body: JSON.stringify({
        create: false,
        endpoint,
        checkinWebhook: false,
        emailValidationRequired: "no"
      })
    }
  );
}