import express from "express";
import { config } from "./config.js";
import { router } from "./routes.js";

const app = express();

app.disable("x-powered-by");

/**
 * Parse JSON requests.
 */
app.use(
  express.json({
    limit: "1mb"
  })
);

/**
 * Parse application/x-www-form-urlencoded requests.
 *
 * Smartwaiver webhooks send unique_id and event
 * via HTTP POST. Supporting URL-encoded bodies
 * makes the webhook handler compatible with both
 * JSON and form-encoded requests.
 */
app.use(
  express.urlencoded({
    extended: true,
    limit: "1mb"
  })
);





app.get("/", (_req, res) => res.status(200).send("ok"));

app.use(router);

app.listen(config.PORT, () => {
  console.log(
    `Asylum waiver integration running on :${config.PORT}`
  );

  console.log(
    `Smartwaiver template: ${config.SMARTWAIVER_TEMPLATE_ID}`
  );
});