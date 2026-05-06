// src/ScreenshotCapture.ts
import { execFile, type ExecFileException } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Logger } from "./logger.js";
import type { ScreenshotInput } from "./schemas.js";

const execFileAsync = promisify(execFile);
const logger = new Logger("ScreenshotCapture");

export interface ScreenshotResult {
  bytes: Buffer;
  mimeType: string;
  savedPath?: string;
  execution_time_seconds: number;
}

export interface ScreenshotError extends Error {
  stdout?: string;
  stderr?: string;
  exitCode?: number | string | null;
  signal?: string | null;
  isPermissionError?: boolean;
  execution_time_seconds: number;
}

const MIME_BY_FORMAT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  tiff: "image/tiff",
  pdf: "application/pdf",
};

export class ScreenshotCapture {
  public async capture(input: ScreenshotInput): Promise<ScreenshotResult> {
    if (os.platform() !== "darwin") {
      const platformError = new Error(
        "Screenshot capture is only supported on macOS.",
      ) as ScreenshotError;
      platformError.name = "UnsupportedPlatformError";
      platformError.execution_time_seconds = 0;
      throw platformError;
    }

    const format = input.format ?? "png";
    const mimeType = MIME_BY_FORMAT[format] ?? "application/octet-stream";

    // Decide capture path: explicit output_path, otherwise temp file we clean up.
    const isTempFile = !input.output_path;
    const capturePath =
      input.output_path ??
      path.join(os.tmpdir(), `mcp-screenshot-${Date.now()}-${process.pid}.${format}`);

    const args: string[] = ["-x", "-t", format];
    if (input.include_cursor) args.push("-C");

    switch (input.mode ?? "fullscreen") {
      case "fullscreen":
        // No mode flags. -x disables sound; capture writes the merged display.
        break;
      case "display":
        // -D <num> selects display, 1-based.
        args.push("-D", String(input.display_index));
        break;
      case "window":
        // -l <window_id> selects a specific window by CGWindowID.
        args.push("-l", String(input.window_id));
        break;
      case "area": {
        const a = input.area!;
        // -R x,y,w,h captures a rectangle.
        args.push("-R", `${a.x},${a.y},${a.width},${a.height}`);
        break;
      }
    }

    args.push(capturePath);

    logger.debug("Running screencapture", { args });
    const start = Date.now();
    try {
      const { stderr } = await execFileAsync("/usr/sbin/screencapture", args, {
        timeout: 15000,
        windowsHide: true,
      });
      if (stderr?.trim()) {
        logger.warn("screencapture stderr on success", { stderr: stderr.trim() });
      }
    } catch (error: unknown) {
      const elapsed = parseFloat(((Date.now() - start) / 1000).toFixed(3));
      const nodeError = error as ExecFileException;
      const stderr = nodeError.stderr?.toString() ?? "";
      // macOS 14+ (and on 26+ for sure) raises an explicit error when Screen Recording
      // permission is missing, instead of silently writing a 0-byte file. Detect both.
      const tccPattern = /could not create image from display|cannot be opened because of permission/i;
      const isTccDenial = tccPattern.test(stderr);
      const message = isTccDenial
        ? "Screen Recording permission denied. The parent process running this MCP server lacks the 'Screen Recording' TCC permission. SSH-launched processes cannot acquire this permission on macOS — run this server via launchd in your GUI session, then grant Screen Recording in System Settings > Privacy & Security."
        : nodeError.message;
      const captureError: ScreenshotError = new Error(message) as ScreenshotError;
      captureError.name = isTccDenial ? "ScreenRecordingPermissionError" : nodeError.name;
      captureError.stdout = nodeError.stdout?.toString();
      captureError.stderr = stderr;
      captureError.exitCode = nodeError.code;
      captureError.signal = nodeError.signal;
      captureError.isPermissionError = isTccDenial;
      captureError.execution_time_seconds = elapsed;
      logger.error("screencapture invocation failed", {
        message: captureError.message,
        stderr: captureError.stderr,
        exitCode: captureError.exitCode,
        isPermissionError: isTccDenial,
      });
      throw captureError;
    }

    // Optional downscale via sips -Z (only meaningful for raster formats).
    if (
      input.max_dimension &&
      input.max_dimension > 0 &&
      (format === "png" || format === "jpg" || format === "tiff")
    ) {
      try {
        await execFileAsync(
          "/usr/bin/sips",
          ["-Z", String(input.max_dimension), capturePath],
          { timeout: 10000, windowsHide: true },
        );
      } catch (sipsError) {
        logger.warn("sips downscale failed; returning original", {
          error: (sipsError as Error).message,
        });
      }
    }

    // Read bytes back.
    let bytes: Buffer;
    try {
      bytes = await fs.readFile(capturePath);
    } catch (readError) {
      const elapsed = parseFloat(((Date.now() - start) / 1000).toFixed(3));
      // Empty/missing file with no stderr is the classic TCC denial signature.
      const tccError: ScreenshotError = new Error(
        "screencapture produced no file. This usually means Screen Recording permission has not been granted to the process running this MCP server. Open System Settings > Privacy & Security > Screen Recording and enable the parent app (e.g., Terminal, the Node binary, or the launchd-managed agent).",
      ) as ScreenshotError;
      tccError.name = "ScreenRecordingPermissionError";
      tccError.isPermissionError = true;
      tccError.execution_time_seconds = elapsed;
      tccError.stderr = (readError as Error).message;
      throw tccError;
    }

    if (bytes.length === 0) {
      const elapsed = parseFloat(((Date.now() - start) / 1000).toFixed(3));
      if (isTempFile) {
        await fs.unlink(capturePath).catch(() => {});
      }
      const emptyError: ScreenshotError = new Error(
        "screencapture wrote a 0-byte file. This is the typical signature of a denied Screen Recording permission on macOS — no error is raised, just an empty image. Grant Screen Recording in System Settings > Privacy & Security and try again.",
      ) as ScreenshotError;
      emptyError.name = "ScreenRecordingPermissionError";
      emptyError.isPermissionError = true;
      emptyError.execution_time_seconds = elapsed;
      throw emptyError;
    }

    const elapsed = parseFloat(((Date.now() - start) / 1000).toFixed(3));
    const result: ScreenshotResult = {
      bytes,
      mimeType,
      execution_time_seconds: elapsed,
    };
    if (input.output_path) {
      result.savedPath = capturePath;
    } else {
      // Caller decides whether to keep — for now always clean temp files after read.
      await fs.unlink(capturePath).catch(() => {});
    }
    return result;
  }
}
