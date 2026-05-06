// Zod input schemas
import { z } from "zod";

// Placeholder for KNOWN_CATEGORIES. In a real scenario, this might be populated dynamically
// or from a more extensive list. For now, ensure it's not empty for z.enum.
// const KNOWN_CATEGORIES = ['basics', 'finder', 'electron_editors', 'safari', 'chrome'] as const; // Keep for reference or future dynamic population

// Allow any string for category, as they are dynamically loaded from the KB.
const DynamicScriptingKnowledgeCategoryEnum = z
  .string()
  .describe(
    "Category of AppleScript/JXA tips. Should match a discovered category ID from the knowledge base.",
  );

export const ExecuteScriptInputSchema = z
  .object({
    kb_script_id: z
      .string()
      .optional()
      .describe(
        "The ID of a knowledge base script to execute. Replaces script_content and script_path if provided.",
      ),
    script_content: z
      .string()
      .optional()
      .describe(
        "The content of the script to execute. Required if kb_script_id or script_path is not provided.",
      ),
    script_path: z
      .string()
      .optional()
      .describe(
        "The path to the script file to execute. Required if kb_script_id or script_content is not provided.",
      ),
    arguments: z
      .array(z.string())
      .optional()
      .describe(
        "Optional arguments to pass to the script. For AppleScript, these are passed to the main `run` handler. For JXA, these are passed to the `run` function.",
      ),
    input_data: z
      .object({})
      .catchall(z.unknown())
      .optional()
      .describe(
        "Optional JSON object to provide named inputs for --MCP_INPUT placeholders in knowledge base scripts.",
      ),
    language: z
      .enum(["applescript", "javascript"])
      .optional()
      .describe(
        "Specifies the scripting language. Crucial for `script_content` and `script_path` if not 'applescript'. Defaults to 'applescript'. Inferred if using `kb_script_id`.",
      ),
    timeout_seconds: z
      .number()
      .int()
      .optional()
      .default(60)
      .describe("The timeout for the script execution in seconds. Defaults to 60."),
    output_format_mode: z
      .enum(["auto", "human_readable", "structured_error", "structured_output_and_error", "direct"])
      .optional()
      .default("auto")
      .describe(
        "Controls osascript output formatting. \n'auto': (Default) Smart selection based on language (AppleScript: human_readable, JXA: direct). \n'human_readable': AppleScript -s h. \n'structured_error': AppleScript -s s. \n'structured_output_and_error': AppleScript -s ss. \n'direct': No -s flags (recommended for JXA).",
      ),
    report_execution_time: z
      .boolean()
      .optional()
      .default(false)
      .describe(
        "If true, the tool will return an additional message containing the formatted script execution time. Defaults to false.",
      ),
    include_executed_script_in_output: z
      .boolean()
      .optional()
      .default(false)
      .describe(
        "If true, the executed script content (after substitutions) or path will be included in the output.",
      ),
    include_substitution_logs: z
      .boolean()
      .optional()
      .default(false)
      .describe(
        "If true, detailed logs of placeholder substitutions will be included in the output.",
      ),
  })
  .refine(
    (data) => {
      const sources = [data.script_content, data.script_path, data.kb_script_id].filter(
        (s) => s !== undefined && s !== null && s !== "",
      );
      return sources.length === 1;
    },
    {
      message:
        "Exactly one of 'script_content', 'script_path', or 'kb_script_id' must be provided and be non-empty.",
      path: ["script_content", "script_path", "kb_script_id"],
    },
  );

export type ExecuteScriptInput = z.infer<typeof ExecuteScriptInputSchema>;

export const GetScriptingTipsInputSchema = z.object({
  category: DynamicScriptingKnowledgeCategoryEnum.optional().describe(
    "Specific category of tips. If omitted with no `search_term`, lists all categories.",
  ),
  search_term: z
    .string()
    .optional()
    .describe("Keyword to search within tip titles, content, keywords, or IDs."),
  list_categories: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "If true, returns only the list of available categories and their descriptions. Overrides other parameters.",
    ),
  refresh_database: z
    .boolean()
    .optional()
    .describe("If true, forces a reload of the knowledge base before processing the request."),
  limit: z
    .number()
    .int()
    .positive()
    .optional()
    .default(10)
    .describe("Maximum number of results to return. Default is 10."),
});

export type GetScriptingTipsInput = z.infer<typeof GetScriptingTipsInputSchema>;

// Output is always { content: [{ type: "text", text: "string_output" }] }
// No specific Zod schema needed for output beyond what MCP SDK handles.

export const ScreenshotInputSchema = z
  .object({
    mode: z
      .enum(["fullscreen", "display", "window", "area"])
      .optional()
      .default("fullscreen")
      .describe(
        "What to capture. 'fullscreen' = all displays merged into one image. 'display' = a single display (use display_index). 'window' = a specific window (use window_id). 'area' = a rectangle (use area).",
      ),
    display_index: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("1-based display index. Required when mode='display'. Pass 1 for the main display."),
    window_id: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "Window ID. Required when mode='window'. Discoverable via `execute_script` running an AppleScript that queries window IDs.",
      ),
    area: z
      .object({
        x: z.number().int().nonnegative(),
        y: z.number().int().nonnegative(),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
      })
      .optional()
      .describe(
        "Rectangle to capture. Required when mode='area'. Origin is top-left of the primary display, in points (not pixels).",
      ),
    format: z
      .enum(["png", "jpg", "tiff", "pdf"])
      .optional()
      .default("png")
      .describe("Image format. Defaults to 'png'."),
    include_cursor: z
      .boolean()
      .optional()
      .default(false)
      .describe("If true, the mouse cursor is rendered into the screenshot."),
    max_dimension: z
      .number()
      .int()
      .positive()
      .optional()
      .default(1568)
      .describe(
        "Downscale so the longest edge is at most this many pixels (uses macOS `sips -Z`). Defaults to 1568 (matches Anthropic vision input limit; saves bandwidth). Set to 0 to disable downscaling.",
      ),
    output_path: z
      .string()
      .optional()
      .describe(
        "Optional absolute POSIX path to save the screenshot to. If omitted, capture goes to a temp file that is deleted after the response is built.",
      ),
    return_inline: z
      .boolean()
      .optional()
      .default(true)
      .describe(
        "If true (default), the response includes the image as a base64 image content block. Set to false when output_path is set and you only want the path back (e.g., very large captures).",
      ),
  })
  .refine(
    (data) => data.mode !== "display" || data.display_index !== undefined,
    { message: "display_index is required when mode='display'", path: ["display_index"] },
  )
  .refine(
    (data) => data.mode !== "window" || data.window_id !== undefined,
    { message: "window_id is required when mode='window'", path: ["window_id"] },
  )
  .refine((data) => data.mode !== "area" || data.area !== undefined, {
    message: "area is required when mode='area'",
    path: ["area"],
  });

export type ScreenshotInput = z.infer<typeof ScreenshotInputSchema>;
