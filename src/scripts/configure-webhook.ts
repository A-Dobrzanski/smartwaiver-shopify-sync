import { config } from "../config.js";
import { configureWebhook } from "../smartwaiver.js";

async function main() {
  try {
    const endpoint =
      `${config.APP_BASE_URL.replace(/\/$/, "")}/webhooks/smartwaiver`;

    const result = await configureWebhook(endpoint);

    console.log(
      JSON.stringify(result, null, 2)
    );

    console.log(
      `\nConfigured Smartwaiver webhook: ${endpoint}`
    );
  } catch (error) {
    console.error("\nSmartwaiver webhook configuration failed:");
    console.error(
      error instanceof Error
        ? error.message
        : error
    );

    process.exit(1);
  }
}

main();
