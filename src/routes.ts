import {
  Router,
  type Request,
  type Response,
  type NextFunction
} from "express";

import { config } from "./config.js";
import { db } from "./db.js";

import {
  createPrefill,
  getSignedWaiver,
  getTemplate
} from "./smartwaiver.js";

import {
  syncSmartwaiverCustomer,
  setSmartwaiverCustomerMetafields
} from "./shopify.js";

import { createWaiverSchema } from "./validation.js";

export const router = Router();

/**
 * ==================================================
 * SHARED SECRET AUTHENTICATION
 * ==================================================
 */

function requireSecret(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const suppliedSecret =
    req.header("x-integration-secret");

  if (
    !suppliedSecret ||
    suppliedSecret !== config.INTEGRATION_SECRET
  ) {
    return res.status(401).json({
      error: "Unauthorized"
    });
  }

  next();
}

/**
 * ==================================================
 * HEALTH CHECK
 * ==================================================
 */

router.get(
  "/health",
  (_req, res) => {
    res.json({
      ok: true,
      service:
        "asylum-shopify-smartwaiver-integration",
      templateId:
        config.SMARTWAIVER_TEMPLATE_ID,
      timestamp:
        new Date().toISOString()
    });
  }
);

/**
 * ==================================================
 * SMARTWAIVER TEMPLATE
 * ==================================================
 */

router.get(
  "/api/smartwaiver/template",
  requireSecret,
  async (_req, res) => {
    try {
      const result =
        await getTemplate();

      res.json(result);
    } catch (error) {
      console.error(
        "Smartwaiver template request failed:",
        error
      );

      res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : "Smartwaiver request failed"
      });
    }
  }
);

/**
 * ==================================================
 * CREATE SMARTWAIVER PREFILL
 * ==================================================
 *
 * Flow:
 *
 * Shopify
 *   ↓
 * POST /api/smartwaiver/prefill
 *   ↓
 * Validate request
 *   ↓
 * Generate external ID
 *   ↓
 * Create Smartwaiver prefill
 *   ↓
 * Save Waiver in Prisma
 *   ↓
 * Return prefill URL
 *
 * The Prisma record becomes the application's
 * source of truth for the Shopify <-> Smartwaiver
 * relationship.
 */

router.post(
  "/api/smartwaiver/prefill",
  requireSecret,
  async (req, res) => {
    try {
      /**
       * ------------------------------------------------
       * VALIDATE REQUEST
       * ------------------------------------------------
       */

      const parsed =
        createWaiverSchema.safeParse(
          req.body
        );

      if (!parsed.success) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid waiver request.",
          details:
            parsed.error.flatten()
        });
      }

      const input =
        parsed.data;

      /**
       * ------------------------------------------------
       * BUILD EXTERNAL ID
       * ------------------------------------------------
       *
       * This value is also sent to Smartwaiver.
       *
       * Example:
       *
       * shopify_123456789
       */

      const externalId =
        input.shopifyOrderNumericId
          ? `shopify_${input.shopifyOrderNumericId}`
          : `shopify_${input.shopifyOrderGid.replace(
              /[^A-Za-z0-9_]/g,
              "_"
            )}`;

      console.log(
        "\n========================================"
      );

      console.log(
        "SMARTWAIVER PREFILL REQUEST"
      );

      console.log(
        "========================================"
      );

      console.log(
        `Shopify Order: ${input.shopifyOrderGid}`
      );

      console.log(
        `Shopify Customer: ${
          input.shopifyCustomerGid ??
          "Not provided"
        }`
      );

      console.log(
        `External ID: ${externalId}`
      );

      /**
       * ------------------------------------------------
       * CHECK FOR EXISTING WAIVER
       * ------------------------------------------------
       *
       * This prevents accidentally creating multiple
       * waiver records for the same Shopify order.
       */

      const existing =
        await db.waiver.findUnique({
          where: {
            shopifyOrderGid:
              input.shopifyOrderGid
          }
        });

      if (
        existing &&
        existing.status === "SIGNED"
      ) {
        console.log(
          "Existing waiver is already SIGNED."
        );

        return res.json({
          ok: true,

          existing: true,

          status:
            existing.status,

          waiverId:
            existing.smartwaiverId,

          prefillId:
            existing.prefillId,

          prefillUrl:
            existing.prefillUrl,

          externalId:
            existing.externalId
        });
      }

      /**
       * ------------------------------------------------
       * CREATE SMARTWAIVER PREFILL
       * ------------------------------------------------
       */

      const result =
        await createPrefill(
          input
        );

      const prefill =
        result?.prefill ??
        result;

      const prefillId =
        prefill?.uuid ??
        prefill?.id ??
        null;

      const prefillUrl =
        prefill?.url ??
        prefill?.webUrl ??
        prefill?.web_url ??
        null;

      if (!prefillId) {
        throw new Error(
          "Smartwaiver did not return a prefill UUID."
        );
      }

      if (!prefillUrl) {
        throw new Error(
          "Smartwaiver did not return a prefill URL."
        );
      }

      /**
       * ------------------------------------------------
       * CALCULATE EXPIRATION
       * ------------------------------------------------
       */

      const expirationDate =
        new Date(
          Date.now() +
            config.SMARTWAIVER_PREFILL_EXPIRATION_SECONDS *
              1000
        );

      /**
       * ------------------------------------------------
       * CREATE OR UPDATE PRISMA RECORD
       * ------------------------------------------------
       */

      const waiver =
        await db.waiver.upsert({
          where: {
            shopifyOrderGid:
              input.shopifyOrderGid
          },

          create: {
            shopifyOrderGid:
              input.shopifyOrderGid,

            shopifyOrderNumericId:
              input.shopifyOrderNumericId ??
              null,

            shopifyCustomerGid:
              input.shopifyCustomerGid ??
              null,

            externalId,

            prefillId:
              String(prefillId),

            templateId:
              config.SMARTWAIVER_TEMPLATE_ID,

            prefillUrl,

            status:
              "PENDING",

            expirationDate
          },

          update: {
            shopifyOrderNumericId:
              input.shopifyOrderNumericId ??
              undefined,

            shopifyCustomerGid:
              input.shopifyCustomerGid ??
              undefined,

            externalId,

            prefillId:
              String(prefillId),

            templateId:
              config.SMARTWAIVER_TEMPLATE_ID,

            prefillUrl,

            status:
              "PENDING",

            expirationDate,

            errorMessage:
              null
          }
        });

      console.log(
        "\nWAIVER DATABASE RECORD"
      );

      console.log(
        "----------------------------------------"
      );

      console.log(
        `Database ID: ${waiver.id}`
      );

      console.log(
        `External ID: ${waiver.externalId}`
      );

      console.log(
        `Prefill ID: ${waiver.prefillId}`
      );

      console.log(
        `Status: ${waiver.status}`
      );

      console.log(
        `Expires: ${waiver.expirationDate?.toISOString() ?? "Unknown"}`
      );

      console.log(
        "\nSMARTWAIVER PREFILL CREATED"
      );

      console.log(
        "----------------------------------------"
      );

      console.log(
        `Prefill URL: ${prefillUrl}`
      );

      /**
       * ------------------------------------------------
       * RESPONSE
       * ------------------------------------------------
       */

      return res.json({
        ok: true,

        existing: false,

        waiver: {
          id:
            waiver.id,

          status:
            waiver.status,

          externalId:
            waiver.externalId,

          prefillId:
            waiver.prefillId,

          prefillUrl:
            waiver.prefillUrl,

          templateId:
            waiver.templateId,

          expirationDate:
            waiver.expirationDate
        }
      });
    } catch (error) {
      console.error(
        "\n========================================"
      );

      console.error(
        "SMARTWAIVER PREFILL REQUEST FAILED"
      );

      console.error(
        "========================================"
      );

      console.error(
        error instanceof Error
          ? error.stack ??
              error.message
          : error
      );

      /**
       * Try to record the error against the
       * Shopify order if we have one.
       */

      try {
        const orderGid =
          req.body
            ?.shopifyOrderGid;

        if (orderGid) {
          await db.waiver.update({
            where: {
              shopifyOrderGid:
                orderGid
            },

            data: {
              status:
                "ERROR",

              errorMessage:
                error instanceof Error
                  ? error.message
                  : String(error)
            }
          });
        }
      } catch {
        /**
         * Do not allow database error handling
         * to hide the original error.
         */
      }

      return res.status(502).json({
        ok: false,

        error:
          error instanceof Error
            ? error.message
            : "Smartwaiver prefill request failed"
      });
    }
  }
);

/**
 * ==================================================
 * SMARTWAIVER WEBHOOK
 * ==================================================
 *
 * Smartwaiver sends:
 *
 * {
 *   "unique_id": "...",
 *   "event": "new-waiver"
 * }
 *
 * The webhook endpoint returns immediately.
 *
 * Processing occurs asynchronously.
 */

router.post(
  "/webhooks/smartwaiver",
  async (req, res) => {
    console.log(
      "\n========================================"
    );

    console.log(
      "SMARTWAIVER HTTP REQUEST RECEIVED"
    );

    console.log(
      "========================================"
    );

    console.log(
      "Content-Type:",
      req.headers["content-type"]
    );

    console.log(
      "Request body:",
      JSON.stringify(
        req.body,
        null,
        2
      )
    );

    /**
     * Smartwaiver expects a quick response.
     */

    res.status(200).json({
      received: true
    });

    /**
     * Process asynchronously.
     */

    void processSmartwaiverWebhook(
      req.body
    ).catch(
      (error) => {
        console.error(
          "\n========================================"
        );

        console.error(
          "SMARTWAIVER WEBHOOK PROCESSING FAILED"
        );

        console.error(
          "========================================"
        );

        console.error(
          error instanceof Error
            ? error.stack ??
                error.message
            : error
        );
      }
    );
  }
);

/**
 * ==================================================
 * PROCESS SMARTWAIVER WEBHOOK
 * ==================================================
 */

async function processSmartwaiverWebhook(
  body: any
) {
  console.log(
    "\n========================================"
  );

  console.log(
    "SMARTWAIVER WEBHOOK PROCESSING"
  );

  console.log(
    "========================================\n"
  );

  /**
   * ------------------------------------------------
   * EXTRACT WEBHOOK VALUES
   * ------------------------------------------------
   */

  const uniqueId =
    body?.unique_id ??
    body?.payload?.unique_id ??
    body
      ?.api_webhook_template_message_get
      ?.payload
      ?.unique_id ??
    body
      ?.api_webhook_account_message_get
      ?.payload
      ?.unique_id;

  const event =
    body?.event ??
    body?.payload?.event ??
    body
      ?.api_webhook_template_message_get
      ?.payload
      ?.event ??
    body
      ?.api_webhook_account_message_get
      ?.payload
      ?.event;

  if (!uniqueId) {
    console.warn(
      "Smartwaiver webhook missing unique_id."
    );

    return;
  }

  console.log(
    `Smartwaiver event: ${
      event ?? "unknown"
    }`
  );

  console.log(
    `Smartwaiver waiver ID: ${uniqueId}`
  );

  /**
   * ------------------------------------------------
   * GET COMPLETE SIGNED WAIVER
   * ------------------------------------------------
   */

  const result =
    await getSignedWaiver(
      String(uniqueId)
    );

  const waiver =
    result?.waiver ??
    result;

  if (!waiver) {
    throw new Error(
      "Smartwaiver response did not contain a waiver."
    );
  }

  /**
   * ------------------------------------------------
   * CHECK TEMPLATE
   * ------------------------------------------------
   */

  const templateId =
    String(
      waiver.templateId ??
        waiver.template_id ??
        ""
    );

  if (
    templateId !==
    config.SMARTWAIVER_TEMPLATE_ID
  ) {
    console.log(
      "Ignoring waiver from different template:"
    );

    console.log(
      `Received: ${templateId}`
    );

    console.log(
      `Expected: ${config.SMARTWAIVER_TEMPLATE_ID}`
    );

    return;
  }

  /**
   * ------------------------------------------------
   * EXTRACT EXTERNAL ID
   * ------------------------------------------------
   *
   * This is what connects the signed Smartwaiver
   * back to the Shopify order.
   */

  const externalId =
    String(
      waiver.external_id ??
        waiver.externalId ??
        ""
    );

  console.log(
    `Smartwaiver external ID: ${
      externalId || "Not provided"
    }`
  );

  /**
   * ------------------------------------------------
   * FIND PRISMA WAIVER
   * ------------------------------------------------
   */

  let waiverRecord =
    externalId
      ? await db.waiver.findUnique({
          where: {
            externalId
          }
        })
      : null;

  /**
   * If external_id was not returned by Smartwaiver,
   * try matching the Smartwaiver ID.
   */

  if (!waiverRecord) {
    waiverRecord =
      await db.waiver.findUnique({
        where: {
          smartwaiverId:
            String(uniqueId)
        }
      });
  }

  if (!waiverRecord) {
    console.log(
      "No prefill record found; treating as a direct waiver."
    );

    waiverRecord =
      await db.waiver.upsert({
        where: {
          smartwaiverId: String(uniqueId)
        },
        create: {
          shopifyOrderGid: `smartwaiver:${uniqueId}`,
          externalId: `smartwaiver_${uniqueId}`,
          smartwaiverId: String(uniqueId),
          templateId: config.SMARTWAIVER_TEMPLATE_ID,
          status: "PENDING"
        },
        update: {}
      });
  }

  console.log(
    "\nMATCHED DATABASE WAIVER"
  );

  console.log(
    "----------------------------------------"
  );

  console.log(
    `Database ID: ${waiverRecord.id}`
  );

  console.log(
    `Shopify Order: ${waiverRecord.shopifyOrderGid}`
  );

  console.log(
    `Shopify Customer: ${
      waiverRecord.shopifyCustomerGid ??
      "Not provided"
    }`
  );

  console.log(
    `Current Status: ${waiverRecord.status}`
  );

  /**
   * ------------------------------------------------
   * IDEMPOTENCY
   * ------------------------------------------------
   *
   * Smartwaiver may send the webhook more than once.
   *
   * If we've already marked the waiver SIGNED,
   * don't create another database record.
   *
   * We still allow Shopify synchronization below
   * because the operation is itself idempotent.
   */

  const alreadySigned =
    waiverRecord.status ===
      "SIGNED" &&
    waiverRecord.smartwaiverId ===
      String(uniqueId);

  if (alreadySigned) {
    console.log(
      "\nWebhook appears to be a duplicate."
    );

    console.log(
      "Waiver is already marked SIGNED."
    );
  }

  /**
   * ------------------------------------------------
   * EXTRACT GUARDIAN
   * ------------------------------------------------
   */

  const guardian =
    waiver.guardian ??
    waiver.guardianInfo ??
    null;

  /**
   * ------------------------------------------------
   * EXTRACT PARTICIPANTS
   * ------------------------------------------------
   */

  const participants =
    Array.isArray(
      waiver.participants
    )
      ? waiver.participants
      : [];

  const participant =
    participants[0] ??
    null;

  /**
   * ------------------------------------------------
   * GUARDIAN / CUSTOMER INFORMATION
   * ------------------------------------------------
   *
   * The guardian is the Shopify customer because
   * the guardian is the adult responsible for the
   * minor waiver.
   */

  const firstNonEmpty = (
    ...values: unknown[]
  ): string => {
    for (const value of values) {
      if (value === null || value === undefined) {
        continue;
      }

      const text = String(value).trim();

      if (text) {
        return text;
      }
    }

    return "";
  };

  /**
   * A guardian only counts if it actually has a name
   * (an empty guardian object should be ignored).
   */
  const hasPerson = (person: any): boolean =>
    Boolean(
      person &&
        firstNonEmpty(
          person.firstName,
          person.first_name,
          person.lastName,
          person.last_name
        )
    );

  /**
   * Minor check: use Smartwaiver's isMinor flag if present,
   * otherwise work it out from the date of birth.
   */
  const isMinorParticipant = (person: any): boolean => {
    if (!person) {
      return false;
    }

    if (typeof person.isMinor === "boolean") {
      return person.isMinor;
    }

    if (typeof person.is_minor === "boolean") {
      return person.is_minor;
    }

    const dob = person.dob
      ? new Date(person.dob)
      : null;

    if (dob && !Number.isNaN(dob.getTime())) {
      const eighteenth = new Date(dob);

      eighteenth.setFullYear(
        eighteenth.getFullYear() + 18
      );

      return eighteenth.getTime() > Date.now();
    }

    return false;
  };

  /**
   * WHO IS THE SHOPIFY CUSTOMER?
   *
   * Always an adult:
   *   1. the guardian, if the form has one (Minor form)
   *   2. otherwise the first participant who is 18+
   *      (Adult form, Adult + Minor form)
   *   3. otherwise the first participant
   */
  const adultParticipants =
    participants.filter(
      (item: any) =>
        !isMinorParticipant(item)
    );

  const customerPerson: any =
    hasPerson(guardian)
      ? guardian
      : adultParticipants[0] ??
        participant ??
        null;

  const firstName = firstNonEmpty(
    customerPerson?.firstName,
    customerPerson?.first_name,
    waiver.firstName,
    waiver.first_name
  );

  const middleName = firstNonEmpty(
    customerPerson?.middleName,
    customerPerson?.middle_name
  );

  const lastName = firstNonEmpty(
    customerPerson?.lastName,
    customerPerson?.last_name,
    waiver.lastName,
    waiver.last_name
  );

  const email = firstNonEmpty(
    guardian?.email,
    customerPerson?.email,
    waiver.email,
    waiver.emailAddress
  );

  /**
   * Phone typed into a custom form field (for example a
   * question labelled "Phone Number"). Emergency contact
   * phone numbers are never used.
   */
  const findCustomPhone = (
    ...maps: any[]
  ): string => {
    for (const map of maps) {
      if (!map || typeof map !== "object") {
        continue;
      }

      for (const field of Object.values(map) as any[]) {
        const label = String(
          field?.displayText ??
            field?.label ??
            ""
        );

        if (
          /phone|mobile|cell/i.test(label) &&
          !/emergency/i.test(label)
        ) {
          const value = firstNonEmpty(field?.value);

          if (value) {
            return value;
          }
        }
      }
    }

    return "";
  };

  /**
   * Phone of the customer (an adult): guardian first, then
   * the adult participant, then the waiver-level phone, then
   * a custom phone field. The minor's phone is never used.
   */
  const phone = firstNonEmpty(
    guardian?.phone,
    guardian?.phoneNumber,
    customerPerson?.phone,
    customerPerson?.phoneNumber,
    waiver.phone,
    waiver.phoneNumber,
    findCustomPhone(
      customerPerson?.customParticipantFields,
      guardian?.customGuardianFields,
      waiver.customWaiverFields
    )
  );

  /**
   * Customer address from the signed waiver. Smartwaiver
   * returns it at the waiver level.
   */
  const address = {
    line1: firstNonEmpty(
      waiver.addressLineOne,
      guardian?.addressLineOne,
      customerPerson?.addressLineOne,
      waiver.address?.line1
    ),

    line2: firstNonEmpty(
      waiver.addressLineTwo,
      guardian?.addressLineTwo,
      customerPerson?.addressLineTwo,
      waiver.address?.line2
    ),

    city: firstNonEmpty(
      waiver.addressCity,
      guardian?.addressCity,
      customerPerson?.addressCity,
      waiver.address?.city
    ),

    state: firstNonEmpty(
      waiver.addressState,
      guardian?.addressState,
      customerPerson?.addressState,
      waiver.address?.state
    ),

    postalCode: firstNonEmpty(
      waiver.addressZip,
      guardian?.addressZip,
      customerPerson?.addressZip,
      waiver.address?.postalCode
    ),

    country: firstNonEmpty(
      waiver.addressCountry,
      guardian?.addressCountry,
      customerPerson?.addressCountry,
      waiver.address?.country
    )
  };

  /**
   * Debug: shows how the form was structured and which phone
   * fields Smartwaiver sent (names and last 4 digits only).
   */
  const maskDigits = (value: unknown): string => {
    const digits = String(value ?? "").replace(/\D/g, "");

    return digits ? `…${digits.slice(-4)}` : "(empty)";
  };

  const describePhones = (
    label: string,
    source: any
  ): string[] => {
    if (!source || typeof source !== "object") {
      return [];
    }

    const found: string[] = [];

    for (const [key, value] of Object.entries(source)) {
      if (/phone/i.test(key)) {
        found.push(`${label}.${key}=${maskDigits(value)}`);
      }
    }

    for (const holder of [
      "customParticipantFields",
      "customGuardianFields",
      "customWaiverFields"
    ]) {
      const map = source[holder];

      if (map && typeof map === "object") {
        for (const field of Object.values(map) as any[]) {
          const text = String(field?.displayText ?? "");

          if (/phone/i.test(text)) {
            found.push(
              `${label}.custom[${text}]=${maskDigits(field?.value)}`
            );
          }
        }
      }
    }

    return found;
  };

  console.log(
    `FORM STRUCTURE: guardian=${
      hasPerson(guardian) ? "yes" : "no"
    }, participants=[${participants
      .map((item: any) =>
        isMinorParticipant(item)
          ? "minor"
          : "adult"
      )
      .join(", ")}], customer=${
      customerPerson === guardian
        ? "guardian"
        : customerPerson
        ? "adult participant"
        : "none"
    }`
  );

  console.log(
    "PHONE DEBUG:",
    [
      ...describePhones("waiver", waiver),
      ...describePhones("guardian", guardian),
      ...participants.flatMap((item: any, index: number) =>
        describePhones(`participant${index + 1}`, item)
      )
    ].join(", ") || "no phone fields found"
  );

  /**
   * Minors on this waiver (everyone under 18 who is not the
   * Shopify customer). Their details go into the customer's
   * Notes field in Shopify.
   */
  const minors = participants
    .filter(
      (item: any) =>
        item !== customerPerson &&
        isMinorParticipant(item)
    )
    .map((item: any) => ({
      firstName: firstNonEmpty(
        item.firstName,
        item.first_name
      ),

      lastName: firstNonEmpty(
        item.lastName,
        item.last_name
      ),

      phone: firstNonEmpty(
        item.phone,
        item.phoneNumber,
        findCustomPhone(
          item.customParticipantFields
        )
      ),

      dob: firstNonEmpty(item.dob)
    }))
    .filter(
      (item: any) =>
        item.firstName || item.lastName
    );

  console.log(
    `Minors on waiver: ${minors.length}`
  );

  /**
   * ------------------------------------------------
   * EMAIL IS REQUIRED FOR SHOPIFY SYNC
   * ------------------------------------------------
   */

  if (!email) {
    console.warn(
      "\nCompleted Smartwaiver does not contain an email address."
    );

    console.warn(
      "Guardian:"
    );

    console.warn(
      JSON.stringify(
        guardian,
        null,
        2
      )
    );

    await db.waiver.update({
      where: {
        id:
          waiverRecord.id
      },

      data: {
        status:
          "ERROR",

        errorMessage:
          "Completed Smartwaiver did not contain an email address.",

        lastWebhookEvent:
          event
            ? String(event)
            : null
      }
    });

    return;
  }

  console.log(
    "\nCUSTOMER INFORMATION"
  );

  console.log(
    "----------------------------------------"
  );

  console.log(
    `Name: ${firstName} ${middleName} ${lastName}`
  );

  console.log(
    `Email: ${email}`
  );

  console.log(
    `Phone: ${
      phone ||
      "Not provided"
    }`
  );

  console.log(
    `Address: ${
      [
        address.line1,
        address.line2,
        address.city,
        address.state,
        address.postalCode,
        address.country
      ]
        .filter(Boolean)
        .join(", ") || "Not provided"
    }`
  );

  /**
   * ------------------------------------------------
   * SHOPIFY CUSTOMER SYNC
   * ------------------------------------------------
   */

  const syncResult =
    await syncSmartwaiverCustomer({
      email,

      firstName:
        firstName ||
        undefined,

      lastName:
        lastName ||
        undefined,

      phone:
        phone ||
        undefined,

      address,

      minors,

      waiverId: String(uniqueId)
    });

  const customer =
    syncResult.customer;

  console.log(
    "\nSHOPIFY CUSTOMER SYNC"
  );

  console.log(
    "----------------------------------------"
  );

  console.log(
    `Created: ${syncResult.created}`
  );

  console.log(
    `Updated: ${syncResult.updated}`
  );

  console.log(
    `ID: ${customer.id}`
  );

  console.log(
    `Name: ${
      customer.firstName ??
      ""
    } ${
      customer.lastName ??
      ""
    }`
  );

  console.log(
    `Email: ${
      customer.email ??
      email
    }`
  );

  console.log(
    `Phone: ${
      customer.phone ??
      "Not provided"
    }`
  );

  console.log(
    `Tags: ${
      customer.tags.join(
        ", "
      )
    }`
  );

  /**
   * ------------------------------------------------
   * EXTRACT COMPLETED WAIVER INFORMATION
   * ------------------------------------------------
   */

  const waiverId =
    String(
      waiver.waiverId ??
        waiver.waiver_id ??
        waiver.id ??
        uniqueId
    );

  const completedAtRaw =
    waiver.completedAt ??
    waiver.completed_at ??
    waiver.createdOn ??
    waiver.created_at ??
    null;

  const completedAt =
    completedAtRaw
      ? new Date(
          completedAtRaw
        )
      : new Date();

  /**
   * Ensure the date is valid.
   */

  const validCompletedAt =
    Number.isNaN(
      completedAt.getTime()
    )
      ? new Date()
      : completedAt;

  const waiverUrl =
    waiver.webUrl ??
    waiver.web_url ??
    waiver.url ??
    `https://waiver.smartwaiver.com/w/${config.SMARTWAIVER_TEMPLATE_ID}/web/`;

  const lastSyncedAt =
    new Date();

  /**
   * ------------------------------------------------
   * UPDATE PRISMA RECORD
   * ------------------------------------------------
   *
   * Do this before Shopify metafields so our
   * application database knows the waiver is signed.
   */

  const updatedWaiver =
    await db.waiver.update({
      where: {
        id:
          waiverRecord.id
      },

      data: {
        shopifyCustomerGid:
          customer.id,

        smartwaiverId:
          waiverId,

        templateId:
          config.SMARTWAIVER_TEMPLATE_ID,

        status:
          "SIGNED",

        signedAt:
          validCompletedAt,

        lastWebhookEvent:
          event
            ? String(event)
            : null,

        errorMessage:
          null
      }
    });

  console.log(
    "\nPRISMA WAIVER UPDATED"
  );

  console.log(
    "----------------------------------------"
  );

  console.log(
    `Database ID: ${updatedWaiver.id}`
  );

  console.log(
    `Status: ${updatedWaiver.status}`
  );

  console.log(
    `Smartwaiver ID: ${updatedWaiver.smartwaiverId}`
  );

  console.log(
    `Signed At: ${
      updatedWaiver.signedAt?.toISOString() ??
      "Unknown"
    }`
  );

  /**
   * ------------------------------------------------
   * SHOPIFY CUSTOMER METAFIELDS
   * ------------------------------------------------
   *
   * Shopify's metafieldsSet mutation is appropriate
   * for setting/updating these Customer metafields.
   */

  const metafields =
    await setSmartwaiverCustomerMetafields(
      customer.id,
      {
        status:
          "completed",

        waiverUrl:
          String(
            waiverUrl
          ),

        waiverId,

        completedAt:
          validCompletedAt.toISOString(),

        templateId:
          config.SMARTWAIVER_TEMPLATE_ID,

        lastSyncedAt:
          lastSyncedAt.toISOString()
      }
    );

  console.log(
    "\nSMARTWAIVER CUSTOMER METAFIELDS"
  );

  console.log(
    "----------------------------------------"
  );

  for (
    const metafield of metafields
  ) {
    console.log(
      `${metafield.namespace}.${metafield.key}: ${metafield.value}`
    );
  }

  /**
   * ------------------------------------------------
   * COMPLETE
   * ------------------------------------------------
   */

  console.log(
    "\n========================================"
  );

  console.log(
    "SMARTWAIVER → SHOPIFY SYNC COMPLETE"
  );

  console.log(
    "========================================"
  );

  console.log(
    `Shopify Customer: ${customer.id}`
  );

  console.log(
    `Shopify Order: ${updatedWaiver.shopifyOrderGid}`
  );

  console.log(
    `Smartwaiver ID: ${waiverId}`
  );

  console.log(
    `Status: ${updatedWaiver.status}`
  );

  console.log(
    "========================================\n"
  );
}

/**
 * ==================================================
 * OPTIONAL DEBUG ENDPOINT
 * ==================================================
 *
 * This lets us inspect a waiver record during
 * development without exposing it publicly.
 *
 * Example:
 *
 * GET /api/waivers/:orderGid
 *
 * Header:
 *
 * x-integration-secret: YOUR_SECRET
 *
 * This should eventually be removed or restricted
 * further before production.
 */

router.get(
  "/api/waivers/:orderGid",
  requireSecret,
  async (req, res) => {
    try {
      const orderGid =
        Array.isArray(req.params.orderGid)
          ? req.params.orderGid[0]
          : req.params.orderGid;

      const waiver =
        await db.waiver.findUnique({
          where: {
            shopifyOrderGid:
              orderGid
          }
        });

      if (!waiver) {
        return res.status(404).json({
          ok: false,
          error:
            "Waiver not found."
        });
      }

      return res.json({
        ok: true,
        waiver
      });
    } catch (error) {
      console.error(
        "Waiver lookup failed:",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          error instanceof Error
            ? error.message
            : "Waiver lookup failed"
      });
    }
  }
);