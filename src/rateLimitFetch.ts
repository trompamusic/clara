import { createRateLimiter } from "./util/rateLimiter";

window.fetch = createRateLimiter(window.fetch.bind(window));
