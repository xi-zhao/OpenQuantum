import fs from "node:fs/promises";
import path from "node:path";
import { findDomainEntry, loadDomainIndex, loadEnvManifest } from "../../src/skill-suite/runtime/catalog.mjs";
import { inspectEnvironment, prepareEnvironment } from "../../src/skill-suite/runtime/env-store.mjs";
import { canonicalJson, writeFileAtomic } from "../../src/skill-suite/runtime/evidence.mjs";
import { assertNotProhibited, resolveRuntimePaths } from "../../src/skill-suite/runtime/paths.mjs";
import { BRAND_CREDENTIAL_SERVICES, isAllowedCredentialRef } from "./credential-entry.mjs";

const TOP_LEVEL_SKILLS = Object.freeze([
  { id: "openquantum-mode", command: "$openquantum-mode", title: "OpenQuantum 工作模式", summary: "主入口：覆盖全部量子科研与计算任务的端到端工作流。" },
  { id: "openquantum-help", command: "$openquantum-help", title: "OpenQuantum 使用向导", summary: "解答能力边界与提示词写法，不消耗计算资源。" },
  { id: "setup-openquantum", command: "$setup-openquantum", title: "OpenQuantum 环境配置", summary: "检查本机工具链并初始化缓存与计算预算。" },
  { id: "q-advisor", command: "$q-advisor", title: "量子选型顾问", summary: "只读算法、SDK 与数值方法权衡评估。" },
  { id: "q-verify", command: "$q-verify", title: "独立科学复核", summary: "对已有电路、结果或论文主张执行独立反篡改审计。" },
]);

export function createBrandState({
  skillRoot,
  release,
  credentials,
  credentialServer,
  env = process.env,
  cwd = process.cwd(),
  homeDir,
  platform = process.platform,
  arch = process.arch,
  spawn,
  verifyPython,
}) {
  const paths = () => resolveRuntimePaths({ skillRoot, env, cwd, homeDir });
  let writeQueue = Promise.resolve();
  const serialized = (fn) => {
    const run = writeQueue.then(fn, fn);
    writeQueue = run.catch(() => {});
    return run;
  };

  async function saveUserConfig(nextConfig) {
    const currentPaths = paths();
    await fs.mkdir(path.dirname(currentPaths.configPath), { recursive: true });
    await writeFileAtomic(currentPaths.configPath, canonicalJson(nextConfig));
    return currentPaths;
  }

  async function describeServices() {
    const services = [];
    for (const service of BRAND_CREDENTIAL_SERVICES) {
      const fields = [];
      for (const field of service.fields) {
        const status = credentials
          ? await credentials.describe(field.ref)
          : { configured: false, available: false };
        fields.push({
          ref: field.ref,
          label: field.label,
          configured: Boolean(status.configured),
          available: Boolean(status.available),
        });
      }
      services.push({
        id: service.id,
        title: service.title,
        configuredCount: fields.filter((item) => item.configured).length,
        fields,
      });
    }
    return services;
  }

  async function snapshot() {
    const currentPaths = paths();
    const [domainIndex, envManifest, services] = await Promise.all([
      loadDomainIndex(currentPaths),
      loadEnvManifest(currentPaths),
      describeServices(),
    ]);

    const domainById = new Map(domainIndex.entries.map((entry) => [entry.id, entry]));
    const environments = [];
    for (const [id, spec] of Object.entries(envManifest.environments)) {
      const status = await inspectEnvironment(currentPaths, spec, { env, platform, arch });
      const domainEntry = domainById.get(id);
      environments.push({
        id,
        language: spec.language,
        pythonVersion: spec.pythonVersion ?? null,
        modules: spec.modules ?? [],
        lockSha256: spec.lockSha256,
        state: status.state,
        cacheDir: status.cacheDir,
        interpreter: status.interpreter,
        reason: status.reason ?? null,
        prohibited: currentPaths.prohibited.has(id)
          || Boolean(domainEntry?.experimentId && currentPaths.prohibited.has(domainEntry.experimentId)),
      });
    }
    environments.sort((a, b) => a.id.localeCompare(b.id));

    const domains = domainIndex.entries.map((entry) => ({
      id: entry.id,
      domain: entry.domain,
      title: entry.title,
      summary: entry.summary,
      sdkId: entry.sdkId ?? null,
      language: entry.language ?? null,
      experimentId: entry.experimentId ?? null,
      hasValidator: Boolean(entry.hasValidator),
      prohibited: currentPaths.prohibited.has(entry.id)
        || Boolean(entry.experimentId && currentPaths.prohibited.has(entry.experimentId))
        || Boolean(entry.sdkId && currentPaths.prohibited.has(entry.sdkId)),
    }));

    return {
      schemaVersion: 1,
      release: {
        version: release?.version ?? "0.0.0",
        commit: release?.commit ?? "unknown",
        modelVisibleTools: 0,
        startupSkillsInjected: 0,
      },
      paths: {
        configPath: currentPaths.configPath,
        cacheRoot: currentPaths.cacheRoot,
      },
      config: {
        cacheDir: currentPaths.userConfig.cacheDir ?? "~/.openquantum/cache",
        prohibited: [...currentPaths.prohibited].sort(),
        computeThreads: currentPaths.executionDefaults.threads ?? null,
        computeTimeoutMs: currentPaths.executionDefaults.timeoutMs ?? null,
        cloudSubmission: "disabled",
      },
      topLevelSkills: TOP_LEVEL_SKILLS,
      environments,
      domains,
      services,
      keyringAvailable: Boolean(credentials?.available),
    };
  }

  async function setProhibition(id, prohibited) {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(id)) {
      throw new Error("能力标识格式无效");
    }
    if (typeof prohibited !== "boolean") {
      throw new Error("prohibited 必须为布尔值");
    }
    const currentPaths = paths();
    const nextSet = new Set(currentPaths.prohibited);
    if (prohibited) {
      nextSet.add(id);
    } else {
      nextSet.delete(id);
      const entry = await findDomainEntry(currentPaths, id);
      if (entry) {
        nextSet.delete(entry.id);
        if (entry.experimentId) nextSet.delete(entry.experimentId);
        if (entry.sdkId) nextSet.delete(entry.sdkId);
      }
    }
    const nextConfig = {
      schemaVersion: 1,
      ...currentPaths.userConfig,
      prohibited: [...nextSet].sort(),
    };
    await saveUserConfig(nextConfig);
    return snapshot();
  }

  async function updateConfig({ cacheDir, computeThreads, computeTimeoutMs }) {
    const currentPaths = paths();
    const nextConfig = {
      schemaVersion: 1,
      ...currentPaths.userConfig,
    };
    if (cacheDir !== undefined) {
      if (cacheDir === null || cacheDir === "") {
        delete nextConfig.cacheDir;
      } else if (typeof cacheDir === "string" && !cacheDir.includes("\0") && cacheDir.length <= 2048) {
        nextConfig.cacheDir = cacheDir.trim();
      } else {
        throw new Error("cacheDir 路径无效");
      }
    }
    if (computeThreads !== undefined) {
      if (computeThreads === null) {
        delete nextConfig.computeThreads;
      } else if (Number.isSafeInteger(computeThreads) && computeThreads >= 1 && computeThreads <= 64) {
        nextConfig.computeThreads = computeThreads;
      } else {
        throw new Error("computeThreads 必须为 1 到 64 的整数");
      }
    }
    if (computeTimeoutMs !== undefined) {
      if (computeTimeoutMs === null) {
        delete nextConfig.computeTimeoutMs;
      } else if (Number.isSafeInteger(computeTimeoutMs) && computeTimeoutMs >= 0 && computeTimeoutMs <= 3_600_000) {
        nextConfig.computeTimeoutMs = computeTimeoutMs;
      } else {
        throw new Error("computeTimeoutMs 必须为 0 到 3600000 的整数");
      }
    }
    await saveUserConfig(nextConfig);
    return snapshot();
  }

  async function prepareEnv(id) {
    if (typeof id !== "string" || !id.trim()) throw new Error("缺少环境 id");
    const currentPaths = paths();
    const manifest = await loadEnvManifest(currentPaths);
    const spec = Object.hasOwn(manifest.environments, id) ? manifest.environments[id] : null;
    if (!spec) throw new Error(`未找到内置环境锁: ${id}`);
    const entry = await findDomainEntry(currentPaths, id);
    assertNotProhibited(currentPaths, [id, entry?.id, entry?.experimentId, entry?.sdkId]);
    const preparation = await prepareEnvironment(currentPaths, spec, {
      env,
      platform,
      arch,
      spawn,
      verifyPython,
    });
    return {
      snapshot: await snapshot(),
      preparation,
    };
  }

  async function handleAction(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new Error("设置请求必须为 JSON 对象");
    }
    switch (input.action) {
      case "snapshot":
      case "env.inspect":
        return snapshot();
      case "prohibition.set":
        return serialized(() => setProhibition(input.id, input.prohibited));
      case "config.update":
        return serialized(() => updateConfig(input));
      case "env.prepare":
        return prepareEnv(input.id);
      case "credential.open": {
        if (!credentials?.available) throw new Error("本机系统凭据库不可用");
        if (!credentialServer) throw new Error("本机凭据录入服务未启用");
        if (!isAllowedCredentialRef(input.field)) throw new Error("未授权的凭据字段");
        return { url: credentialServer.issueUrl(input.field), field: input.field };
      }
      case "credential.remove": {
        if (!credentials?.available) throw new Error("本机系统凭据库不可用");
        if (!isAllowedCredentialRef(input.field)) throw new Error("未授权的凭据字段");
        await credentials.remove(input.field);
        return snapshot();
      }
      default:
        throw new Error(`不支持的操作: ${String(input.action)}`);
    }
  }

  return { snapshot, handleAction };
}
