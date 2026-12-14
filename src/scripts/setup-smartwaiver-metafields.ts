import {
  createSmartwaiverMetafieldDefinitions
} from "../shopify.js";

async function main() {
  console.log(
    "\n========================================"
  );

  console.log(
    "SMARTWAIVER SHOPIFY METAFIELD SETUP"
  );

  console.log(
    "========================================\n"
  );

  console.log(
    "Creating/updating metafield definitions...\n"
  );

  const definitions =
    await createSmartwaiverMetafieldDefinitions();

  console.log(
    "METAFIELD DEFINITIONS"
  );

  console.log(
    "----------------------------------------"
  );

  for (const item of definitions) {
    console.log(
      `Name: ${item.name}`
    );

    console.log(
      `Namespace: ${item.namespace}`
    );

    console.log(
      `Key: ${item.key}`
    );

    console.log(
      `ID: ${item.id}`
    );

    console.log(
      "----------------------------------------"
    );
  }

  console.log(
    "\n========================================"
  );

  console.log(
    "METAFIELD SETUP COMPLETE"
  );

  console.log(
    "========================================\n"
  );
}

main().catch((error) => {
  console.error(
    "\nMetafield setup failed:"
  );

  console.error(error);

  process.exit(1);
});