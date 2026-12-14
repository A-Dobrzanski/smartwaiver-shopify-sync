import { syncSmartwaiverCustomer } from "../shopify.js";

async function main() {
  const result = await syncSmartwaiverCustomer({
    email: "your-test-email@example.com", // use a NEW email you control
    firstName: "Test",
    lastName: "Waiver",
    phone: "(503) 555-0142",
    address: {
      line1: "123 Test Street",
      line2: "Apt 4",
      city: "Portland",
      state: "OR",
      postalCode: "97201",
      country: "US"
    }
  });

  console.log("\nRESULT");
  console.log("Created:", result.created);
  console.log("Updated:", result.updated);
  console.log("Address saved:", result.addressUpdated);
  console.log("Customer:", JSON.stringify(result.customer, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});