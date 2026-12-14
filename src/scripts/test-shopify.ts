import {
  getShopInfo,
  syncSmartwaiverCustomer
} from "../shopify.js";

async function main() {
  try {
    console.log(
      "\n========================================"
    );

    console.log(
      "SHOPIFY CONNECTION TEST"
    );

    console.log(
      "========================================\n"
    );

    console.log(
      "Connecting to Shopify...\n"
    );

    const shop =
      await getShopInfo();

    console.log(
      "SHOPIFY STORE"
    );

    console.log(
      "----------------------------------------"
    );

    console.log(
      `Name: ${shop.name}`
    );

    console.log(
      `Shop ID: ${shop.id}`
    );

    console.log(
      `myshopify domain: ${shop.myshopifyDomain}`
    );

    console.log(
      `Primary domain: ${
        shop.primaryDomain?.url ??
        "Not configured"
      }`
    );

    console.log(
      "\nCreating/updating test customer...\n"
    );

    const result =
      await syncSmartwaiverCustomer({
        email:
          "smartwaiver-test@example.com",

        firstName:
          "Smartwaiver",

        lastName:
          "Integration Test",

        phone:
          "5035550199"
      });

    const customer =
      result.customer;

    console.log(
      "SHOPIFY CUSTOMER"
    );

    console.log(
      "----------------------------------------"
    );

    console.log(
      `Created: ${result.created}`
    );

    console.log(
      `Updated: ${result.updated}`
    );

    console.log(
      `ID: ${customer.id}`
    );

    console.log(
      `Name: ${
        customer.firstName ?? ""
      } ${
        customer.lastName ?? ""
      }`
    );

    console.log(
      `Email: ${
        customer.email ?? ""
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
        customer.tags.join(", ")
      }`
    );

    console.log(
      "\n========================================"
    );

    console.log(
      "SHOPIFY TEST PASSED"
    );

    console.log(
      "========================================\n"
    );

  } catch (error) {

    console.error(
      "\n========================================"
    );

    console.error(
      "SHOPIFY TEST FAILED"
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