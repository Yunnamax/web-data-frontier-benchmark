import axios from "axios";
import { normalizeBody } from "../check.js";
import type { Provider } from "../types.js";
import { httpErrorMessage, lazy, requireEnv } from "./_shared.js";

const MASSIVE_BASE_URL = "https://render.joinmassive.com";

/**
 * Difficulty pool to request. Every provider in this benchmark runs in its strongest
 * anti-bot mode; `high` is documented but not yet released, so `medium` is our ceiling.
 */
const DIFFICULTY = "medium";

const client = lazy(() =>
  axios.create({
    baseURL: MASSIVE_BASE_URL,
    headers: { Authorization: `Bearer ${requireEnv("MASSIVE_API_TOKEN")}` },
    // Targets return HTML — keep the body as raw text rather than letting axios parse it.
    responseType: "text",
    transformResponse: [(data: unknown) => data]
  })
);

/** Massive Web Render API — GET /browser with the target url. https://docs.joinmassive.com */
export const massive: Provider = {
  name: "massive",
  envKeys: ["MASSIVE_API_TOKEN"],
  async fetch(url, { timeoutMs, signal }) {
    try {
      const response = await client().request({
        url: "/browser",
        method: "GET",
        params: {
          url,
          difficulty: DIFFICULTY,
          // expiration=0 disables caching. Without it, attempts 2-5 of each target
          // would be served from the 1-day cache, inflating both success and latency.
          expiration: 0
        },
        signal,
        timeout: timeoutMs
      });

      return { body: normalizeBody(response.data), statusCode: response.status };
    } catch (e) {
      throw new Error(httpErrorMessage("Massive", e));
    }
  }
};