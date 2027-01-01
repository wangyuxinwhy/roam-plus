// Stable agent-facing tool names for `edic.exa`.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { ExaToolsKind } from "./contract.ts";

/** Code Mode namespace (`edic__exa__tools`). */
export const EXA_TOOLS = agentKind(ExaToolsKind.name);

/** Web search tool (`edic__exa__tools__search`). */
export const EXA_SEARCH = agentTool(ExaToolsKind.name, "search");

/** Batch page content extraction tool (`edic__exa__tools__contents`). */
export const EXA_CONTENTS = agentTool(ExaToolsKind.name, "contents");

/** Similarity search tool (`edic__exa__tools__find_similar`). */
export const EXA_FIND_SIMILAR = agentTool(ExaToolsKind.name, "find-similar");
