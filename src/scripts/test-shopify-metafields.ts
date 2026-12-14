import {
  setSmartwaiverCustomerMetafields,
} from "../shopify.js";

const TEST_CUSTOMER_ID =
  "gid://shopify/Customer/11081693757746";

async function main() {
  try {
    console.log("\n========================================");
    console.log("SMARTWAIVER SHOPIFY METAFIELD TEST");
    console.log("========================================\n");

    console.log("Customer:");
    console.log(TEST_CUSTOMER_ID);

    console.log("\nWriting test Smartwaiver data...\n");

    const now = new Date().toISOString();

    const metafields =
      await setSmartwaiverCustomerMetafields(
        TEST_CUSTOMER_ID,
        {
          status: "completed",

          waiverUrl:
            "https://waiver.smartwaiver.com/p/TEST-SHOPIFY-INTEGRATION/",

          waiverId:
            "test-smartwaiver-123456",

          completedAt: now,

          templateId:
            "6192c4818026c",

          lastSyncedAt: now,
        }
      );

    console.log("METAFIELDS WRITTEN");
    console.log("----------------------------------------");

    for (const metafield of metafields) {
      console.log(
        `${metafield.namespace}.${metafield.key}`
      );

      console.log(
        `Value: ${metafield.value}`
      );

      console.log();
    }

    console.log(
      "========================================"
    );
    console.log(
      "SMARTWAIVER METAFIELD TEST PASSED"
    );
    console.log(
      "========================================\n"
    );
  } catch (error) {
    console.error(
      "\n========================================"
    );
    console.error(
      "SMARTWAIVER METAFIELD TEST FAILED"
    );
    console.error(
      "========================================\n"
    );

    console.error(
      error instanceof Error
        ? error.message
        : error
    );

    process.exit(1);
  }
}

main();