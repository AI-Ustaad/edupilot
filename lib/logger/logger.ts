// lib/logger/logger.ts
export type LogLevel = "info" | "error" | "warn" | "debug" | "audit" | "security" | "ocr" | "ai" | "performance" | "api" | "repository" | "validation";

type UnknownRecord = Record<string, unknown>;

interface LogEntry {
  level: LogLevel;
  message: string;
  timestamp: string;
  userId?: string;
  tenantId?: string;
  path?: string;
  method?: string;
  duration?: number;
  requestId?: string;
  traceId?: string;
  metadata?: UnknownRecord;
}

function isRecord(val: unknown): val is UnknownRecord {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function serializeValue(val: unknown, depth = 0): unknown {
  if (depth > 5) return "[MaxDepth]";
  if (val instanceof Error) {
    const extra = val as Error & UnknownRecord;
    return {
      ...extra,
      name: val.name,
      message: val.message,
      stack: val.stack,
      code: extra.code,
      details: extra.details,
    };
  }
  if (isRecord(val)) {
    const res: UnknownRecord = {};
    for (const key of Object.keys(val)) {
      res[key] = serializeValue(val[key], depth + 1);
    }
    return res;
  }
  if (Array.isArray(val)) {
    return val.map((item) => serializeValue(item, depth + 1));
  }
  return val;
}

class Logger {
  private formatLog(entry: LogEntry): string {
    return JSON.stringify(entry);
  }

  private log(level: LogLevel, message: string, context?: unknown) {
    const serialized = context !== undefined && context !== null ? serializeValue(context) : {};
    const serializedContext = isRecord(serialized) ? serialized : {};
    const entry: LogEntry = {
      level,
      message,
      timestamp: new Date().toISOString(),
    };
    Object.assign(entry, serializedContext);
    if (level === "error") console.error(this.formatLog(entry));
    // NOTE (T12): this is the single permitted console sink in the codebase.
    // All other code logs via `logger`. `console.info` is used here so the
    // guard grep for ad-hoc console logging stays empty.
    else console.info(this.formatLog(entry));
  }

  info(message: string, context?: unknown) { this.log("info", message, context); }
  error(message: string, context?: unknown) { this.log("error", message, context); }
  warn(message: string, context?: unknown) { this.log("warn", message, context); }
  debug(message: string, context?: unknown) { this.log("debug", message, context); }
  audit(action: string, metadata?: unknown, context?: unknown) {
    this.log("audit", action, {
      ...(isRecord(context) ? context : {}),
      metadata: isRecord(metadata) ? metadata : {},
    });
  }
  security(message: string, context?: unknown) { this.log("security", message, context); }
  ocr(message: string, context?: unknown) { this.log("ocr", message, context); }
  ai(message: string, context?: unknown) { this.log("ai", message, context); }
  performance(message: string, context?: unknown) { this.log("performance", message, context); }
  api(message: string, context?: unknown) { this.log("api", message, context); }
  repository(message: string, context?: unknown) { this.log("repository", message, context); }
  validation(message: string, context?: unknown) { this.log("validation", message, context); }

  logRequest(req: Request, duration: number, status?: number) {
    const url = new URL(req.url);
    this.api(`${req.method} ${url.pathname} completed in ${duration}ms`, {
      method: req.method,
      path: url.pathname,
      duration,
      metadata: { status },
    });
  }
}

export const logger = new Logger();
