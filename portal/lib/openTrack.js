// Signed token for the results-email open pixel, so the URL can't be forged.
import { createHmac } from "crypto";
const secret = () => process.env.UNSUBSCRIBE_SECRET || process.env.CRON_SECRET || process.env.FULFILLMENT_PIN || "sacred-open";
export const openToken = (sampleId) => createHmac("sha256", secret()).update("open:" + String(sampleId || "").toUpperCase()).digest("hex").slice(0, 24);
