import { getTemplate } from "../smartwaiver.js";

async function main() {
  try {
    const result = await getTemplate();

    console.log(JSON.stringify(result, null, 2));

    console.log("\n--- CUSTOM WAIVER FIELDS ---");
    console.log(
      JSON.stringify(
        result.template?.customFields ?? [],
        null,
        2
      )
    );

    console.log("\n--- PARTICIPANT CUSTOM FIELDS ---");
    console.log(
      JSON.stringify(
        result.template?.participantCustomFields ?? [],
        null,
        2
      )
    );
  } catch (error) {
    console.error("\nSmartwaiver request failed:");
    console.error(
      error instanceof Error
        ? error.message
        : error
    );

    process.exit(1);
  }
}

main();