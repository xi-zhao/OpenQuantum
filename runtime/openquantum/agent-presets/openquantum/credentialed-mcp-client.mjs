/**
 * Thin credential adapter for the Harness-native MCP client.
 *
 * Harness owns credential storage and MCP lifecycle. This trusted preset
 * plugin only resolves named credential references once at startup and passes
 * them to the official stdio child-process environment. Secret values never
 * enter Cordis YAML, browser snapshots, logs, or Session events.
 */

import path from "node:path";
import { pathToFileURL } from "node:url";
import { projectRoot as openQuantumProjectRoot } from "../../project-root.mjs";
import { confinedMcpLaunch } from "./execution-boundary.mjs";

import { credentialRef } from "@deepseek-ai/dsh-credentials";
import { apply as applyMcpClient } from "@deepseek-ai/dsh-mcp-client";

// Presets are copied to DSH_HOME; shared hardware guardrails stay in source.
const {
  BLOCKED_ACCOUNT_OPERATIONS,
  GUARDED_HARDWARE_SERVERS,
  classifyHardwareRisk,
  isSafeCredentialEnvName,
  validateHardwareToolArguments,
} = await import(pathToFileURL(path.join(
  openQuantumProjectRoot, "src/lib/mcp-hardware-guard.mjs",
)).href);

const ENVIRONMENT_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_CREDENTIALS = 8;

export const name = "openquantum-credentialed-mcp-client";
export const inject = ["tools", "credentials", "sandbox"];

function record(value, field) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${field} must be an object`);
  }
  return value;
}

/**
 * Resolve a bounded env-name -> credential-ref mapping without mutating input.
 * Exported as the module's test seam; callers still use the ordinary Cordis
 * apply Interface.
 */
export async function resolveCredentialedMcpConfig(config, resolveCredential) {
  const source = record(config, "credentialed MCP config");
  const credentialEnv = record(source.credentialEnv ?? {}, "credentialEnv");
  const optionalCredentialEnv = record(
    source.optionalCredentialEnv ?? {},
    "optionalCredentialEnv",
  );
  const requiredEntries = Object.entries(credentialEnv);
  const optionalEntries = Object.entries(optionalCredentialEnv);
  if (
    requiredEntries.length + optionalEntries.length === 0 ||
    requiredEntries.length + optionalEntries.length > MAX_CREDENTIALS
  ) {
    throw new TypeError(
      `credentialEnv and optionalCredentialEnv must contain between one and ${MAX_CREDENTIALS} total entries`,
    );
  }

  const env = { ...record(source.env ?? {}, "env") };
  const seenEnvironmentNames = new Set();
  const inject = async (environmentName, referenceValue, required) => {
    if (
      !ENVIRONMENT_NAME.test(environmentName) ||
      typeof referenceValue !== "string" ||
      !ENVIRONMENT_NAME.test(referenceValue) ||
      seenEnvironmentNames.has(environmentName)
    ) {
      throw new TypeError(
        "credentialEnv names and references must be unique POSIX identifiers",
      );
    }
    if (!isSafeCredentialEnvName(environmentName)) {
      throw new TypeError(
        `credentialEnv target ${environmentName} is a reserved runtime or loader environment variable`,
      );
    }
    seenEnvironmentNames.add(environmentName);
    const resolved = await resolveCredential(referenceValue);
    if (required && !resolved?.value) {
      throw new Error(`MCP credential ${referenceValue} is not configured`);
    }
    if (resolved?.value) env[environmentName] = resolved.value;
  };
  for (const [environmentName, referenceValue] of requiredEntries) {
    await inject(environmentName, referenceValue, true);
  }
  for (const [environmentName, referenceValue] of optionalEntries) {
    await inject(environmentName, referenceValue, false);
  }

  const mcpConfig = { ...source };
  delete mcpConfig.scientific;
  delete mcpConfig.readOnly;
  delete mcpConfig.credentialEnv;
  delete mcpConfig.optionalCredentialEnv;
  return { ...mcpConfig, env };
}

/**
 * Register tool-level and parameter-level guards scoped to one credentialed MCP
 * server. Blocks account mutations, validates arguments/bounds, honors readOnly
 * mode, and escalates billable/destructive external-write operations to ask.
 */
export function installHardwareToolGuards(ctx, config = {}) {
  const serverName = config.serverName;
  if (typeof serverName !== "string" || !serverName || !ctx?.tools?.guard) return;
  const prefix = `mcp__${serverName}__`;
  const isGuardedHardware = GUARDED_HARDWARE_SERVERS.has(serverName);
  const parseOperation = toolName => (
    typeof toolName === "string" && toolName.startsWith(prefix)
      ? toolName.slice(prefix.length)
      : null
  );

  ctx.tools.guard(exec => {
    const operation = parseOperation(exec?.name);
    if (!operation) return;
    if (BLOCKED_ACCOUNT_OPERATIONS.has(operation)) {
      return "Account management tools are blocked in OpenQuantum; configure credentials only through OpenQuantum settings.";
    }
    try {
      validateHardwareToolArguments(serverName, operation, exec?.arguments ?? {});
    } catch (error) {
      return error.message;
    }
    if (isGuardedHardware) {
      const risk = classifyHardwareRisk(serverName, operation, exec?.arguments ?? {});
      if (risk === "external-write" && (config.readOnly === true || process.env.OPENQUANTUM_HARDWARE_WRITE_MODE === "read-only")) {
        return `Blocked ${serverName}.${operation}: hardware MCP is in read-only mode (external-write disabled).`;
      }
    }
  });

  if (isGuardedHardware && typeof ctx.on === "function") {
    ctx.on("tools/pre-execute", async (exec, next) => {
      const decision = await next();
      const operation = parseOperation(exec?.name);
      if (!operation || decision.kind === "deny") return decision;
      const risk = classifyHardwareRisk(serverName, operation, exec?.arguments ?? {});
      if (risk === "external-write") {
        if (config.readOnly === true || process.env.OPENQUANTUM_HARDWARE_WRITE_MODE === "read-only") {
          return {
            kind: "deny",
            reason: `Blocked ${serverName}.${operation}: hardware MCP is in read-only mode (external-write disabled).`,
          };
        }
        if (decision.kind === "allow") {
          return {
            kind: "ask",
            reason: `此操作（${serverName}.${operation}）属于 external-write，可能提交或取消真实量子任务并消耗账户配额，需要明确确认。`,
          };
        }
      }
      return decision;
    });
  }
}

export async function apply(ctx, config) {
  // Establish containment before even resolving named service secrets.
  const launch = config.scientific ? await confinedMcpLaunch(ctx.sandbox, config) : {};
  if (launch.dispose) ctx.effect(() => launch.dispose);
  const credentials = ctx.get("credentials");
  if (!credentials) {
    throw new Error("Harness credential service is unavailable");
  }
  const resolved = await resolveCredentialedMcpConfig(config, async (reference) =>
    credentials.resolve(credentialRef(reference)),
  );
  installHardwareToolGuards(ctx, config);
  await applyMcpClient(ctx, { ...resolved, ...(config.scientific ? {
    command: launch.command, args: launch.args, env: { ...resolved.env, ...launch.env },
  } : {}) });
}
