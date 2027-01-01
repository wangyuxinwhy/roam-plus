import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveProvider } from "./provider-server.ts";

export default defineFacet(serveProvider);
