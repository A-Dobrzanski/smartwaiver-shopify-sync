import { createPrefill } from "../smartwaiver.js";
import type { CreateWaiverInput } from "../types.js";

async function main() {
  try {
    const input: CreateWaiverInput = {
      shopifyOrderGid:
        "gid://shopify/Order/9999999999999",

      shopifyOrderNumericId:
        "9999999999999",

      minors: [
        {
          firstName: "Test",
          middleName: "Minor",
          lastName: "Customer",
          phone: "5035550100",
          dob: "2012-06-15",

          address: {
            line1: "123 Test Street",
            line2: "Apt 1",
            city: "Portland",
            state: "OR",
            postalCode: "97201",
            country: "US",
          },
        },
      ],

      guardian: {
        firstName: "Test",
        middleName: "Parent",
        lastName: "Guardian",

        relationship: "Parent",

        phone: "5035550111",

        dob: "1985-04-20",

        email: "test@example.com",

        emergencyContact: {
          firstName: "Emergency",
          lastName: "Contact",
          phone: "5035550122",
        },

        driversLicense: {
          number: "TEST123456",
          state: "OR",
        },
      },
    };

    console.log("\n========================================");
    console.log("SMARTWAIVER PREFILL TEST");
    console.log("========================================\n");

    console.log("Creating test prefill...");

    const result = await createPrefill(input);

    console.log("\n========================================");
    console.log("SMARTWAIVER PREFILL RESPONSE");
    console.log("========================================\n");

    console.log(JSON.stringify(result, null, 2));

    console.log("\n========================================");
    console.log("PREFILL URL");
    console.log("========================================\n");

    console.log(result?.prefill?.url ?? "No prefill URL returned.");

    console.log("\n========================================");
    console.log("PREFILL UUID");
    console.log("========================================\n");

    console.log(result?.prefill?.uuid ?? "No prefill UUID returned.");

    console.log("\n");
  } catch (error) {
    console.error("\n========================================");
    console.error("SMARTWAIVER PREFILL TEST FAILED");
    console.error("========================================\n");

    console.error(
      error instanceof Error
        ? error.message
        : error
    );

    process.exit(1);
  }
}

main();