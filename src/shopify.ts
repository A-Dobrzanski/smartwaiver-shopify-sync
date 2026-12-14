import { config } from "./config.js";

const SHOPIFY_BASE_URL =
  `https://${config.SHOPIFY_STORE_DOMAIN}`;

let cachedAccessToken:
  string | null = null;

let cachedAccessTokenExpiresAt = 0;

/**
 * --------------------------------------------------
 * SHOPIFY ACCESS TOKEN
 * --------------------------------------------------
 *
 * Shopify client-credentials tokens expire after
 * approximately 24 hours.
 *
 * We automatically request a new token when the
 * existing token is missing or close to expiration.
 */
async function getShopifyAccessToken(): Promise<string> {
  const now = Date.now();

  /**
   * Reuse the existing token if it has more than
   * 60 seconds remaining.
   */
  if (
    cachedAccessToken &&
    now < cachedAccessTokenExpiresAt - 60_000
  ) {
    return cachedAccessToken!;
  }

  console.log(
    "Requesting Shopify Admin API access token..."
  );

  const response = await fetch(
    `${SHOPIFY_BASE_URL}/admin/oauth/access_token`,
    {
      method: "POST",

      headers: {
        "Content-Type":
          "application/x-www-form-urlencoded"
      },

      body:
        new URLSearchParams({
          grant_type:
            "client_credentials",

          client_id:
            config.SHOPIFY_CLIENT_ID,

          client_secret:
            config.SHOPIFY_CLIENT_SECRET
        }).toString()
    }
  );

  const text =
    await response.text();

  let body: any;

  try {
    body =
      text
        ? JSON.parse(text)
        : {};
  } catch {
    body = {
      raw: text
    };
  }

  if (
    !response.ok ||
    !body?.access_token
  ) {
    throw new Error(
      `Shopify token request failed: ${response.status} ${JSON.stringify(
        body
      )}`
    );
  }

  cachedAccessToken =
    body.access_token;

  const expiresIn =
    Number(body.expires_in ?? 86400);

  cachedAccessTokenExpiresAt =
    now + expiresIn * 1000;

  console.log(
    "Shopify Admin API access token obtained."
  );

  return cachedAccessToken!;
}

/**
 * --------------------------------------------------
 * SHOPIFY GRAPHQL
 * --------------------------------------------------
 */
async function shopifyGraphQL<T>(
  query: string,
  variables: Record<string, unknown> = {}
): Promise<T> {
  const accessToken =
    await getShopifyAccessToken();

  const response = await fetch(
    `${SHOPIFY_BASE_URL}/admin/api/${config.SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",

      headers: {
        "Content-Type":
          "application/json",

        "X-Shopify-Access-Token":
          accessToken
      },

      body: JSON.stringify({
        query,
        variables
      })
    }
  );

  const text =
    await response.text();

  let body: any;

  try {
    body =
      text
        ? JSON.parse(text)
        : {};
  } catch {
    body = {
      raw: text
    };
  }

  if (!response.ok) {
    throw new Error(
      `Shopify HTTP ${response.status}: ${JSON.stringify(
        body
      )}`
    );
  }

  if (
    body.errors &&
    body.errors.length
  ) {
    throw new Error(
      `Shopify GraphQL error: ${JSON.stringify(
        body.errors,
        null,
        2
      )}`
    );
  }

  return body.data as T;
}

/**
 * --------------------------------------------------
 * SHOP INFORMATION
 * --------------------------------------------------
 */
export async function getShopInfo() {
  const data =
    await shopifyGraphQL<{
      shop: {
        id: string;
        name: string;
        myshopifyDomain: string;
        primaryDomain: {
          url: string;
        } | null;
      };
    }>(
      `
        query ShopInfo {
          shop {
            id
            name
            myshopifyDomain
            primaryDomain {
              url
            }
          }
        }
      `
    );

  return data.shop;
}

/**
 * --------------------------------------------------
 * FIND CUSTOMER BY EMAIL
 * --------------------------------------------------
 */
export async function getCustomerByEmail(
  email: string
) {
  const data =
    await shopifyGraphQL<{
      customers: {
        nodes: Array<{
          id: string;
          firstName: string | null;
          lastName: string | null;
          email: string | null;
          phone: string | null;
          tags: string[];
        }>;
      };
    }>(
      `
        query FindCustomer(
          $query: String!
        ) {
          customers(
            first: 1
            query: $query
          ) {
            nodes {
              id
              firstName
              lastName
              email
              phone
              tags
            }
          }
        }
      `,
      {
        query: `email:${email}`
      }
    );

  return (
    data.customers.nodes[0] ??
    null
  );
}

/**
 * --------------------------------------------------
 * FIND CUSTOMER(S) BY FIRST + LAST NAME
 * --------------------------------------------------
 *
 * Used only as a fallback when there is no email match.
 *
 * This intentionally returns ALL matches (up to a small
 * cap) rather than just the first one. The caller must
 * treat more than one match as "ambiguous" and refuse to
 * auto-update, per the safe-matching requirement: we
 * never want to attach a waiver to the wrong customer
 * because two people happen to share a name.
 */
function escapeShopifySearchTerm(value: string): string {
  /**
   * Shopify's search syntax uses double quotes to delimit
   * an exact phrase. Strip any embedded double quotes so
   * we can't break out of that phrase, and collapse
   * whitespace so multi-word names still match as a phrase.
   */
  return value
    .replace(/"/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

export async function getCustomersByName(
  firstName: string,
  lastName: string
) {
  const safeFirstName =
    escapeShopifySearchTerm(firstName);

  const safeLastName =
    escapeShopifySearchTerm(lastName);

  if (!safeFirstName || !safeLastName) {
    return [];
  }

  const data =
    await shopifyGraphQL<{
      customers: {
        nodes: Array<{
          id: string;
          firstName: string | null;
          lastName: string | null;
          email: string | null;
          phone: string | null;
          tags: string[];
        }>;
      };
    }>(
      `
        query FindCustomersByName(
          $query: String!
        ) {
          customers(
            first: 5
            query: $query
          ) {
            nodes {
              id
              firstName
              lastName
              email
              phone
              tags
            }
          }
        }
      `,
      {
        query: `first_name:"${safeFirstName}" AND last_name:"${safeLastName}"`
      }
    );

  return data.customers.nodes;
}

/**
 * --------------------------------------------------
 * PHONE HELPERS
 * --------------------------------------------------
 *
 * Shopify only accepts phone numbers it can parse into
 * international (E.164) format, e.g. +15035551234.
 * Smartwaiver gives us whatever the person typed, e.g.
 * "(503) 555-1234", so we normalize it first.
 *
 * Numbers without a "+" are assumed to be US/Canada.
 * Returns undefined if the number can't be made valid.
 */
export function normalizePhoneForShopify(
  raw?: string | null
): string | undefined {
  if (!raw) {
    return undefined;
  }

  const trimmed = String(raw).trim();
  const digits = trimmed.replace(/\D/g, "");

  if (!digits) {
    return undefined;
  }

  if (trimmed.startsWith("+")) {
    return digits.length >= 8 && digits.length <= 15
      ? `+${digits}`
      : undefined;
  }

  if (digits.length === 10) {
    return `+1${digits}`;
  }

  if (digits.length === 11 && digits.startsWith("1")) {
    return `+${digits}`;
  }

  return undefined;
}

/**
 * Set to true if a new Smartwaiver phone number should
 * replace a different phone number already on the Shopify
 * customer. When false, the phone is only filled in when
 * the customer has none.
 */
const OVERWRITE_EXISTING_PHONE = false;

/**
 * Saves the phone on a Shopify customer in its own
 * request, so a rejected number (invalid, or already used
 * by another customer) can never block the name / email /
 * "Waiver signed" tag sync. Returns the saved phone, or
 * null if Shopify refused it.
 */
async function trySetCustomerPhone(
  customerId: string,
  phone: string
): Promise<string | null> {
  try {
    const data =
      await shopifyGraphQL<{
        customerUpdate: {
          customer: {
            id: string;
            phone: string | null;
          } | null;

          userErrors: Array<{
            field: string[] | null;
            message: string;
          }>;
        };
      }>(
        `
          mutation CustomerPhoneUpdate(
            $input: CustomerInput!
          ) {
            customerUpdate(
              input: $input
            ) {
              customer {
                id
                phone
              }

              userErrors {
                field
                message
              }
            }
          }
        `,
        {
          input: {
            id: customerId,
            phone
          }
        }
      );

    if (data.customerUpdate.userErrors.length) {
      console.warn(
        `Shopify did not accept phone ${phone} for customer ${customerId}: ${JSON.stringify(
          data.customerUpdate.userErrors
        )}`
      );

      return null;
    }

    const saved =
      data.customerUpdate.customer?.phone ??
      phone;

    console.log(
      `Phone saved on Shopify customer ${customerId}: ${saved}`
    );

    return saved;
  } catch (error) {
    console.warn(
      `Failed to save phone on Shopify customer ${customerId}:`,
      error instanceof Error
        ? error.message
        : error
    );

    return null;
  }
}

/**
 * --------------------------------------------------
 * ADDRESS HELPERS
 * --------------------------------------------------
 */
export interface SmartwaiverAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

/**
 * Shopify wants a 2-letter country code (US, CA, ...).
 * Smartwaiver may send "US" or "United States". If no
 * country is given but the state is a 2-letter code, we
 * assume the US, matching the phone-number assumption.
 */
function normalizeCountryCode(
  country?: string,
  state?: string
): string | undefined {
  const value =
    (country ?? "")
      .trim()
      .toUpperCase()
      .replace(/\./g, "");

  if (/^[A-Z]{2}$/.test(value)) {
    return value;
  }

  if (
    [
      "USA",
      "UNITED STATES",
      "UNITED STATES OF AMERICA"
    ].includes(value)
  ) {
    return "US";
  }

  if (value === "CANADA") {
    return "CA";
  }

  if (
    !value &&
    /^[A-Za-z]{2}$/.test((state ?? "").trim())
  ) {
    return "US";
  }

  return undefined;
}

/**
 * Saves the Smartwaiver address as the customer's address,
 * in its own request so a rejected address can never block
 * the name / email / phone / "Waiver signed" tag sync.
 *
 * Only fills in an address when the customer does not
 * already have one, so a real shipping address is never
 * replaced. Returns true if an address was saved.
 */
async function trySetCustomerAddress(
  customerId: string,
  address: SmartwaiverAddress | undefined,
  names: {
    firstName?: string;
    lastName?: string;
  }
): Promise<boolean> {
  try {
    const line1 = (address?.line1 ?? "").trim();
    const city = (address?.city ?? "").trim();
    const zip = (address?.postalCode ?? "").trim();

    if (!address || !line1 || (!city && !zip)) {
      return false;
    }

    const existingData =
      await shopifyGraphQL<{
        customer: {
          defaultAddress: {
            id: string;
          } | null;
        } | null;
      }>(
        `
          query CustomerDefaultAddress(
            $id: ID!
          ) {
            customer(id: $id) {
              defaultAddress {
                id
              }
            }
          }
        `,
        {
          id: customerId
        }
      );

    if (existingData.customer?.defaultAddress) {
      console.log(
        `Customer ${customerId} already has an address — leaving it unchanged.`
      );

      return false;
    }

    const state = (address.state ?? "").trim();
    const line2 = (address.line2 ?? "").trim();
    const countryCode =
      normalizeCountryCode(
        address.country,
        state
      );

    const data =
      await shopifyGraphQL<{
        customerUpdate: {
          customer: {
            id: string;
          } | null;

          userErrors: Array<{
            field: string[] | null;
            message: string;
          }>;
        };
      }>(
        `
          mutation CustomerAddressUpdate(
            $input: CustomerInput!
          ) {
            customerUpdate(
              input: $input
            ) {
              customer {
                id
              }

              userErrors {
                field
                message
              }
            }
          }
        `,
        {
          input: {
            id: customerId,

            addresses: [
              {
                address1: line1,

                ...(line2
                  ? { address2: line2 }
                  : {}),

                ...(city
                  ? { city }
                  : {}),

                ...(zip
                  ? { zip }
                  : {}),

                ...(/^[A-Za-z]{2,3}$/.test(state)
                  ? {
                      provinceCode:
                        state.toUpperCase()
                    }
                  : {}),

                ...(countryCode
                  ? { countryCode }
                  : {}),

                ...(names.firstName
                  ? {
                      firstName:
                        names.firstName
                    }
                  : {}),

                ...(names.lastName
                  ? {
                      lastName:
                        names.lastName
                    }
                  : {})
              }
            ]
          }
        }
      );

    if (data.customerUpdate.userErrors.length) {
      console.warn(
        `Shopify did not accept the address for customer ${customerId}: ${JSON.stringify(
          data.customerUpdate.userErrors
        )}`
      );

      return false;
    }

    console.log(
      `Address saved on Shopify customer ${customerId}: ${line1}, ${city} ${state} ${zip}`
    );

    return true;
  } catch (error) {
    console.warn(
      `Failed to save address on Shopify customer ${customerId}:`,
      error instanceof Error
        ? error.message
        : error
    );

    return false;
  }
}

/**
 * --------------------------------------------------
 * MINOR INFORMATION → CUSTOMER NOTE
 * --------------------------------------------------
 */
export interface SmartwaiverMinor {
  firstName?: string;
  lastName?: string;
  phone?: string;
  dob?: string;
}

/**
 * Adds one line per minor to the customer's Notes field in
 * Shopify, for example:
 *
 *   Minor: Jamie Smith, Phone (503) 555-0142, DOB 2014-05-02 (waiver ABC123)
 *
 * Existing notes are kept (lines are only appended), and a
 * minor that is already listed is never added twice, so a
 * repeated webhook or a second waiver for the same child will
 * not create duplicates. Done in its own request so a note
 * problem can never block the rest of the sync.
 */
async function trySetCustomerMinorNote(
  customerId: string,
  minors: SmartwaiverMinor[] | undefined,
  waiverId?: string
): Promise<boolean> {
  try {
    if (!minors || !minors.length) {
      return false;
    }

    const existingData =
      await shopifyGraphQL<{
        customer: {
          note: string | null;
        } | null;
      }>(
        `
          query CustomerNote(
            $id: ID!
          ) {
            customer(id: $id) {
              note
            }
          }
        `,
        {
          id: customerId
        }
      );

    const existingNote =
      existingData.customer?.note ?? "";

    const newLines: string[] = [];

    for (const minor of minors) {
      const name = [
        (minor.firstName ?? "").trim(),
        (minor.lastName ?? "").trim()
      ]
        .filter(Boolean)
        .join(" ");

      if (!name) {
        continue;
      }

      const dob = (minor.dob ?? "").trim();

      const phone = (minor.phone ?? "").trim();

      const prefix = `Minor: ${name}`;

      const alreadyListed = [
        ...existingNote.split("\n"),
        ...newLines
      ].some(
        (line) =>
          (line === prefix ||
            line.startsWith(`${prefix},`) ||
            line.startsWith(`${prefix} (`)) &&
          (!dob || line.includes(`DOB ${dob}`))
      );

      if (alreadyListed) {
        continue;
      }

      const details = [
        phone ? `Phone ${phone}` : "",
        dob ? `DOB ${dob}` : ""
      ].filter(Boolean);

      const line = `${prefix}${
        details.length
          ? `, ${details.join(", ")}`
          : ""
      }`;

      newLines.push(
        waiverId
          ? `${line} (waiver ${waiverId})`
          : line
      );
    }

    if (!newLines.length) {
      console.log(
        `Minor information already in the notes for customer ${customerId} — nothing to add.`
      );

      return false;
    }

    const updatedNote =
      existingNote.trim()
        ? `${existingNote.trimEnd()}\n${newLines.join("\n")}`
        : newLines.join("\n");

    if (updatedNote.length > 5000) {
      console.warn(
        `Customer ${customerId} notes would exceed Shopify's 5000 character limit — minor information not added.`
      );

      return false;
    }

    const data =
      await shopifyGraphQL<{
        customerUpdate: {
          customer: {
            id: string;
          } | null;

          userErrors: Array<{
            field: string[] | null;
            message: string;
          }>;
        };
      }>(
        `
          mutation CustomerNoteUpdate(
            $input: CustomerInput!
          ) {
            customerUpdate(
              input: $input
            ) {
              customer {
                id
              }

              userErrors {
                field
                message
              }
            }
          }
        `,
        {
          input: {
            id: customerId,
            note: updatedNote
          }
        }
      );

    if (data.customerUpdate.userErrors.length) {
      console.warn(
        `Shopify did not accept the notes for customer ${customerId}: ${JSON.stringify(
          data.customerUpdate.userErrors
        )}`
      );

      return false;
    }

    console.log(
      `Minor information added to notes for Shopify customer ${customerId} (${newLines.length} minor${
        newLines.length === 1 ? "" : "s"
      }).`
    );

    return true;
  } catch (error) {
    console.warn(
      `Failed to save minor information for Shopify customer ${customerId}:`,
      error instanceof Error
        ? error.message
        : error
    );

    return false;
  }
}

/**
 * --------------------------------------------------
 * CREATE / UPDATE CUSTOMER
 * --------------------------------------------------
 */
export async function syncSmartwaiverCustomer(
  input: {
    email: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
    address?: SmartwaiverAddress;
    minors?: SmartwaiverMinor[];
    waiverId?: string;
  }
) {
  if (!input.email) {
    throw new Error(
      "Cannot sync Shopify customer without an email."
    );
  }

  const normalizedPhone =
    normalizePhoneForShopify(input.phone);

  if (input.phone && !normalizedPhone) {
    console.warn(
      `Smartwaiver phone "${input.phone}" could not be converted to a valid phone number — skipping phone sync.`
    );
  }

  let existing =
    await getCustomerByEmail(
      input.email
    );

  let matchedBy:
    "email" | "name" | null =
      existing ? "email" : null;

  /**
   * ------------------------------------------------
   * NAME FALLBACK MATCH
   * ------------------------------------------------
   *
   * No email match. If we have a first + last name,
   * try to find an existing Shopify customer by name
   * (e.g. a customer created with a blank email through
   * the website, Shopify Admin, or POS).
   *
   * Safe-matching rule: only treat this as a match when
   * there is EXACTLY ONE customer with that name. Zero
   * matches means there's nobody to update. More than one
   * match is ambiguous — attaching the waiver to the wrong
   * person would be worse than creating a new customer, so
   * we fall through to customerCreate instead of guessing.
   */
  if (
    !existing &&
    input.firstName &&
    input.lastName
  ) {
    const nameMatches =
      await getCustomersByName(
        input.firstName,
        input.lastName
      );

    if (nameMatches.length === 1) {
      existing = nameMatches[0];
      matchedBy = "name";

      console.log(
        `Matched existing Shopify customer by name (no email on file or email differs): ${existing.id}`
      );
    } else if (nameMatches.length > 1) {
      console.warn(
        `Ambiguous name match for "${input.firstName} ${input.lastName}" (${nameMatches.length} candidates) — creating a new customer instead of guessing.`
      );
    }
  }

  /**
   * CUSTOMER DOES NOT EXIST
   */
  if (!existing) {
    const data =
      await shopifyGraphQL<{
        customerCreate: {
          customer: {
            id: string;
            firstName: string | null;
            lastName: string | null;
            email: string | null;
            phone: string | null;
            tags: string[];
          } | null;

          userErrors: Array<{
            field: string[] | null;
            message: string;
          }>;
        };
      }>(
        `
          mutation CustomerCreate(
            $input: CustomerInput!
          ) {
            customerCreate(
              input: $input
            ) {
              customer {
                id
                firstName
                lastName
                email
                phone
                tags
              }

              userErrors {
                field
                message
              }
            }
          }
        `,
        {
          input: {
            email: input.email,

            ...(input.firstName
              ? {
                  firstName:
                    input.firstName
                }
              : {}),

            ...(input.lastName
              ? {
                  lastName:
                    input.lastName
                }
              : {}),

            tags: [
              "Waiver signed"
            ]
          }
        }
      );

    if (
      data.customerCreate.userErrors
        .length
    ) {
      throw new Error(
        `Shopify customerCreate failed: ${JSON.stringify(
          data.customerCreate.userErrors,
          null,
          2
        )}`
      );
    }

    if (
      !data.customerCreate.customer
    ) {
      throw new Error(
        "Shopify customerCreate returned no customer."
      );
    }

    let createdCustomer =
      data.customerCreate.customer;

    /**
     * PHONE (separate request so it can't break the
     * customer / tag creation above)
     */
    if (normalizedPhone) {
      const savedPhone =
        await trySetCustomerPhone(
          createdCustomer.id,
          normalizedPhone
        );

      if (savedPhone) {
        createdCustomer = {
          ...createdCustomer,
          phone: savedPhone
        };
      }
    }

    /**
     * ADDRESS (separate request, same reason as phone)
     */
    const addressSaved =
      await trySetCustomerAddress(
        createdCustomer.id,
        input.address,
        {
          firstName: input.firstName,
          lastName: input.lastName
        }
      );

    /**
     * MINOR INFORMATION → NOTES (separate request)
     */
    const noteSaved =
      await trySetCustomerMinorNote(
        createdCustomer.id,
        input.minors,
        input.waiverId
      );

    return {
      customer: createdCustomer,

      created: true,

      updated: false,

      addressUpdated: addressSaved,

      noteUpdated: noteSaved
    };
  }

  /**
   * CUSTOMER ALREADY EXISTS
   */
  const updateInput:
    Record<string, unknown> = {
      id: existing.id
    };

  /**
   * EMAIL IS THE HIGHEST-PRIORITY FIELD
   *
   * If we matched by email this is already a no-op (the
   * values are identical). If we matched by name — e.g. an
   * existing customer with a blank or stale email — this is
   * exactly the case the integration exists to solve: fill
   * in / correct the email from the completed Smartwaiver.
   */
  const existingEmailNormalized =
    (existing.email ?? "")
      .trim()
      .toLowerCase();

  const incomingEmailNormalized =
    input.email.trim().toLowerCase();

  if (
    existingEmailNormalized !==
    incomingEmailNormalized
  ) {
    updateInput.email = input.email;

    console.log(
      matchedBy === "name"
        ? `Backfilling email onto name-matched customer ${existing.id}: ${input.email}`
        : `Updating email on customer ${existing.id}: ${input.email}`
    );
  }

  if (
    !existing.firstName &&
    input.firstName
  ) {
    updateInput.firstName =
      input.firstName;
  }

  if (
    !existing.lastName &&
    input.lastName
  ) {
    updateInput.lastName =
      input.lastName;
  }

  let customer =
    existing;

  if (
    Object.keys(updateInput).length > 1
  ) {
    const data =
      await shopifyGraphQL<{
        customerUpdate: {
          customer: {
            id: string;
            firstName: string | null;
            lastName: string | null;
            email: string | null;
            phone: string | null;
            tags: string[];
          } | null;

          userErrors: Array<{
            field: string[] | null;
            message: string;
          }>;
        };
      }>(
        `
          mutation CustomerUpdate(
            $input: CustomerInput!
          ) {
            customerUpdate(
              input: $input
            ) {
              customer {
                id
                firstName
                lastName
                email
                phone
                tags
              }

              userErrors {
                field
                message
              }
            }
          }
        `,
        {
          input: updateInput
        }
      );

    if (
      data.customerUpdate.userErrors
        .length
    ) {
      throw new Error(
        `Shopify customerUpdate failed: ${JSON.stringify(
          data.customerUpdate.userErrors,
          null,
          2
        )}`
      );
    }

    if (
      data.customerUpdate.customer
    ) {
      customer =
        data.customerUpdate.customer;
    }
  }

  /**
   * PHONE
   *
   * Only fills in a missing phone unless
   * OVERWRITE_EXISTING_PHONE is true. Done in its own
   * request so a rejected number can't block the email /
   * name / tag sync.
   */
  let phoneUpdated = false;

  if (normalizedPhone) {
    const existingPhoneDigits =
      (customer.phone ?? "").replace(
        /\D/g,
        ""
      );

    const incomingPhoneDigits =
      normalizedPhone.replace(/\D/g, "");

    const shouldSetPhone =
      existingPhoneDigits !==
        incomingPhoneDigits &&
      (!customer.phone ||
        OVERWRITE_EXISTING_PHONE);

    if (shouldSetPhone) {
      const savedPhone =
        await trySetCustomerPhone(
          customer.id,
          normalizedPhone
        );

      if (savedPhone) {
        customer = {
          ...customer,
          phone: savedPhone
        };

        phoneUpdated = true;
      }
    }
  }

  /**
   * ADDRESS
   *
   * Only fills in an address when the customer has none.
   * Own request so a rejected address can't block the
   * email / name / phone / tag sync.
   */
  const addressUpdated =
    await trySetCustomerAddress(
      customer.id,
      input.address,
      {
        firstName:
          customer.firstName ??
          input.firstName,
        lastName:
          customer.lastName ??
          input.lastName
      }
    );

  /**
   * MINOR INFORMATION → NOTES
   *
   * Appends the minor's details to the customer's notes
   * (never replaces existing notes, never duplicates).
   */
  const noteUpdated =
    await trySetCustomerMinorNote(
      customer.id,
      input.minors,
      input.waiverId
    );

  /**
   * ADD WAIVER TAG
   *
   * Shopify's current UserError type does
   * not expose a `code` field here.
   */
  if (
    !customer.tags.includes(
      "Waiver signed"
    )
  ) {
    const data =
      await shopifyGraphQL<{
        tagsAdd: {
          node: {
            id: string;
          } | null;

          userErrors: Array<{
            field: string[] | null;
            message: string;
          }>;
        };
      }>(
        `
          mutation AddWaiverSignedTag(
            $id: ID!
            $tags: [String!]!
          ) {
            tagsAdd(
              id: $id
              tags: $tags
            ) {
              node {
                id
              }

              userErrors {
                field
                message
              }
            }
          }
        `,
        {
          id: customer.id,

          tags: [
            "Waiver signed"
          ]
        }
      );

    if (
      data.tagsAdd.userErrors
        .length
    ) {
      throw new Error(
        `Shopify tagsAdd failed: ${JSON.stringify(
          data.tagsAdd.userErrors,
          null,
          2
        )}`
      );
    }

    customer = {
      ...customer,

      tags: [
        ...customer.tags,
        "Waiver signed"
      ]
    };
  }

  return {
    customer,

    created: false,

    updated:
      Object.keys(updateInput)
        .length > 1 ||
      phoneUpdated ||
      addressUpdated,

    addressUpdated,

    noteUpdated
  };
}

/**
 * --------------------------------------------------
 * SMARTWAIVER CUSTOMER METAFIELDS
 * --------------------------------------------------
 */
export async function setSmartwaiverCustomerMetafields(
  customerId: string,
  values: {
    status: string;
    waiverUrl: string;
    waiverId: string;
    completedAt: string;
    templateId: string;
    lastSyncedAt: string;
  }
) {
  const metafields = [
    {
      namespace: "smartwaiver",
      key: "status",
      value: values.status,
      type: "single_line_text_field"
    },

    {
      namespace: "smartwaiver",
      key: "waiver_url",
      value: values.waiverUrl,
      type: "url"
    },

    {
      namespace: "smartwaiver",
      key: "waiver_id",
      value: values.waiverId,
      type: "single_line_text_field"
    },

    {
      namespace: "smartwaiver",
      key: "completed_at",
      value: values.completedAt,
      type: "date_time"
    },

    {
      namespace: "smartwaiver",
      key: "template_id",
      value: values.templateId,
      type: "single_line_text_field"
    },

    {
      namespace: "smartwaiver",
      key: "last_synced_at",
      value: values.lastSyncedAt,
      type: "date_time"
    }
  ];

  const data =
    await shopifyGraphQL<{
      metafieldsSet: {
        metafields: Array<{
          id: string;
          namespace: string;
          key: string;
          value: string;
        }>;

        userErrors: Array<{
          field: string[] | null;
          message: string;
        }>;
      };
    }>(
      `
        mutation SetSmartwaiverMetafields(
          $metafields: [MetafieldsSetInput!]!
        ) {
          metafieldsSet(
            metafields: $metafields
          ) {
            metafields {
              id
              namespace
              key
              value
            }

            userErrors {
              field
              message
            }
          }
        }
      `,
      {
        metafields:
          metafields.map(
            (metafield) => ({
              ownerId:
                customerId,

              namespace:
                metafield.namespace,

              key:
                metafield.key,

              value:
                metafield.value,

              type:
                metafield.type
            })
          )
      }
    );

  if (
    data.metafieldsSet.userErrors
      .length
  ) {
    throw new Error(
      `Shopify metafieldsSet failed: ${JSON.stringify(
        data.metafieldsSet.userErrors,
        null,
        2
      )}`
    );
  }

  return data.metafieldsSet.metafields;
}

/**
 * --------------------------------------------------
 * SMARTWAIVER CUSTOMER METAFIELD DEFINITIONS
 * --------------------------------------------------
 *
 * Creates the Smartwaiver customer metafield
 * definitions if they do not already exist.
 *
 * If a definition already exists, it is reused.
 * This makes the setup script safe to run repeatedly.
 */
export async function createSmartwaiverMetafieldDefinitions() {
  const definitions = [
    {
      name: "Smartwaiver Status",
      namespace: "smartwaiver",
      key: "status",
      type: "single_line_text_field",
      description:
        "Current Smartwaiver completion status."
    },

    {
      name: "Smartwaiver URL",
      namespace: "smartwaiver",
      key: "waiver_url",
      type: "url",
      description:
        "URL to the completed Smartwaiver."
    },

    {
      name: "Smartwaiver ID",
      namespace: "smartwaiver",
      key: "waiver_id",
      type: "single_line_text_field",
      description:
        "Smartwaiver completion ID."
    },

    {
      name: "Smartwaiver Completed At",
      namespace: "smartwaiver",
      key: "completed_at",
      type: "date_time",
      description:
        "Date and time the Smartwaiver was completed."
    },

    {
      name: "Smartwaiver Template ID",
      namespace: "smartwaiver",
      key: "template_id",
      type: "single_line_text_field",
      description:
        "Smartwaiver template ID used for the waiver."
    },

    {
      name: "Smartwaiver Last Synced At",
      namespace: "smartwaiver",
      key: "last_synced_at",
      type: "date_time",
      description:
        "Date and time the waiver was last synchronized."
    }
  ];

  const results: Array<{
    id: string;
    name: string;
    namespace: string;
    key: string;
  }> = [];

  for (const definition of definitions) {
    /**
     * First check whether the definition already exists.
     */
    const existingData =
      await shopifyGraphQL<{
        metafieldDefinitions: {
          nodes: Array<{
            id: string;
            name: string;
            namespace: string;
            key: string;
          }>;
        };
      }>(
        `
          query FindSmartwaiverMetafieldDefinition(
            $namespace: String!
            $key: String!
          ) {
            metafieldDefinitions(
              first: 1
              ownerType: CUSTOMER
              namespace: $namespace
              key: $key
            ) {
              nodes {
                id
                name
                namespace
                key
              }
            }
          }
        `,
        {
          namespace:
            definition.namespace,

          key:
            definition.key
        }
      );

    const existing =
      existingData
        .metafieldDefinitions
        .nodes[0];

    /**
     * Definition already exists.
     */
    if (existing) {
      console.log(
        `Metafield already exists: ${definition.namespace}.${definition.key}`
      );

      results.push(existing);

      continue;
    }

    /**
     * Definition does not exist.
     * Create it.
     */
    const data =
      await shopifyGraphQL<{
        metafieldDefinitionCreate: {
          createdDefinition: {
            id: string;
            name: string;
            namespace: string;
            key: string;
          } | null;

          userErrors: Array<{
            field: string[] | null;
            message: string;
          }>;
        };
      }>(
        `
          mutation CreateSmartwaiverMetafieldDefinition(
            $definition: MetafieldDefinitionInput!
          ) {
            metafieldDefinitionCreate(
              definition: $definition
            ) {
              createdDefinition {
                id
                name
                namespace
                key
              }

              userErrors {
                field
                message
              }
            }
          }
        `,
        {
          definition: {
            name:
              definition.name,

            namespace:
              definition.namespace,

            key:
              definition.key,

            type:
              definition.type,

            description:
              definition.description,

            ownerType:
              "CUSTOMER"
          }
        }
      );

    if (
      data
        .metafieldDefinitionCreate
        .userErrors
        .length
    ) {
      throw new Error(
        `Shopify metafieldDefinitionCreate failed for ${definition.namespace}.${definition.key}: ${JSON.stringify(
          data
            .metafieldDefinitionCreate
            .userErrors,
          null,
          2
        )}`
      );
    }

    if (
      !data
        .metafieldDefinitionCreate
        .createdDefinition
    ) {
      throw new Error(
        `Shopify did not return a created definition for ${definition.namespace}.${definition.key}.`
      );
    }

    results.push(
      data
        .metafieldDefinitionCreate
        .createdDefinition
    );

    console.log(
      `Created metafield: ${definition.namespace}.${definition.key}`
    );
  }

  return results;
}