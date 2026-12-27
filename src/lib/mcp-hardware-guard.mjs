// Shared host-agnostic security policy for credentialed and external-write
// quantum hardware MCP tools. Enforced by both DSH (credentialed-mcp-client)
// and Codex/Desktop adapters (external/client, settings/codex, project-settings).

export const BLOCKED_ACCOUNT_OPERATIONS = Object.freeze(new Set([
  "setup_ibm_quantum_account_tool",
  "setup_origin_quantum_account_tool",
  "delete_saved_account_tool",
  "list_saved_accounts_tool",
  "active_account_info_tool",
]));

export const HARDWARE_LIMITS = Object.freeze({
  maxShots: 20000,
  maxCircuits: 60,
  maxBatchCircuits: 32,
  maxReproRuns: 20,
  maxGymIterations: 2000,
  maxVqeIterations: 500,
  minTensorboardPort: 1024,
  maxTensorboardPort: 65535,
});

const freezeMap = entries => Object.freeze(Object.fromEntries(entries));

export const HARDWARE_TOOL_POLICY = Object.freeze({
  qiskit_ibm_runtime: freezeMap([
    ["setup_ibm_quantum_account_tool", "external-write"],
    ["delete_saved_account_tool", "external-write"],
    ["list_saved_accounts_tool", "read-only"],
    ["active_account_info_tool", "read-only"],
    ["list_backends_tool", "read-only"],
    ["least_busy_backend_tool", "read-only"],
    ["get_backend_properties_tool", "read-only"],
    ["get_backend_calibration_tool", "read-only"],
    ["get_coupling_map_tool", "read-only"],
    ["find_optimal_qubit_chains_tool", "read-only"],
    ["find_optimal_qv_qubits_tool", "read-only"],
    ["list_my_jobs_tool", "read-only"],
    ["get_job_status_tool", "read-only"],
    ["get_job_results_tool", "read-only"],
    ["active_instance_info_tool", "read-only"],
    ["available_instances_tool", "read-only"],
    ["usage_info_tool", "read-only"],
    ["cancel_job_tool", "external-write"],
    ["run_estimator_tool", "external-write"],
    ["run_sampler_tool", "external-write"],
  ]),
  qiskit_ibm_transpiler: freezeMap([
    ["setup_ibm_quantum_account_tool", "external-write"],
    ["ai_routing_tool", "conditional"],
    ["ai_linear_function_synthesis_tool", "conditional"],
    ["ai_clifford_synthesis_tool", "conditional"],
    ["ai_permutation_synthesis_tool", "conditional"],
    ["ai_pauli_network_synthesis_tool", "conditional"],
    ["hybrid_ai_transpile_tool", "external-write"],
  ]),
  qiskit_gym: freezeMap([
    ["create_permutation_env_tool", "local-write"],
    ["create_linear_function_env_tool", "local-write"],
    ["create_clifford_env_tool", "local-write"],
    ["list_environments_tool", "read-only"],
    ["get_environment_info_tool", "read-only"],
    ["delete_environment_tool", "local-write"],
    ["start_training_tool", "local-write"],
    ["batch_train_environments_tool", "local-write"],
    ["get_training_status_tool", "read-only"],
    ["get_training_metrics_tool", "read-only"],
    ["wait_for_training_tool", "read-only"],
    ["stop_training_tool", "local-write"],
    ["list_training_sessions_tool", "read-only"],
    ["list_tensorboard_experiments_tool", "read-only"],
    ["get_tensorboard_metrics_tool", "read-only"],
    ["start_tensorboard_tool", "local-write"],
    ["stop_tensorboard_tool", "local-write"],
    ["get_tensorboard_status_tool", "read-only"],
    ["synthesize_permutation_tool", "local-write"],
    ["synthesize_linear_function_tool", "local-write"],
    ["synthesize_clifford_tool", "local-write"],
    ["save_model_tool", "local-write"],
    ["load_model_tool", "local-write"],
    ["list_saved_models_tool", "read-only"],
    ["list_loaded_models_tool", "read-only"],
    ["delete_model_tool", "local-write"],
    ["get_model_info_tool", "read-only"],
    ["create_coupling_map_tool", "read-only"],
    ["extract_subtopologies_tool", "read-only"],
    ["list_subtopology_shapes_tool", "read-only"],
    ["get_fake_backend_coupling_map_tool", "read-only"],
    ["list_available_fake_backends_tool", "read-only"],
    ["generate_random_permutation_tool", "read-only"],
    ["generate_random_linear_function_tool", "read-only"],
    ["generate_random_clifford_tool", "read-only"],
    ["convert_qpy_to_qasm3_tool", "read-only"],
    ["convert_qasm3_to_qpy_tool", "read-only"],
  ]),
  qpanda_runtime: freezeMap([
    ["setup_origin_quantum_account_tool", "external-write"],
    ["list_saved_accounts_tool", "read-only"],
    ["active_account_info_tool", "read-only"],
    ["list_qpu_devices_tool", "read-only"],
    ["get_qpu_properties_tool", "read-only"],
    ["sample_tool", "external-write"],
    ["estimate_tool", "external-write"],
    ["get_task_status_tool", "read-only"],
    ["get_task_results_tool", "read-only"],
    ["cancel_task_tool", "external-write"],
    ["list_my_tasks_tool", "read-only"],
    ["create_circuit_observable_binding_tool", "local-write"],
    ["add_product_rule_tool", "local-write"],
    ["add_zip_rule_tool", "local-write"],
    ["estimate_with_binding_tool", "external-write"],
    ["list_bindings_tool", "read-only"],
    ["delete_binding_tool", "local-write"],
    ["batch_sample_tool", "external-write"],
    ["batch_estimate_tool", "external-write"],
  ]),
  quantum_hardware: freezeMap([
    ["list_devices", "read-only"],
    ["get_device_details", "read-only"],
    ["best_qubits", "read-only"],
    ["compare_devices", "read-only"],
    ["queue_status", "read-only"],
    ["device_history", "read-only"],
    ["device_profile", "read-only"],
    ["device_on_date", "read-only"],
    ["submit_job", "external-write"],
    ["job_status", "read-only"],
    ["job_results", "read-only"],
    ["cancel_job", "external-write"],
    ["list_jobs", "read-only"],
    ["run_grover", "external-write"],
    ["run_vqe", "conditional"],
    ["estimate_expectation", "external-write"],
    ["circuit_report", "read-only"],
    ["debug_circuit", "read-only"],
    ["ionq_devices", "read-only"],
    ["ionq_submit_job", "external-write"],
    ["ionq_job_status", "read-only"],
    ["ionq_job_results", "read-only"],
    ["estimate_ionq_gates", "read-only"],
    ["estimate_ionq_cost", "read-only"],
    ["get_alerts", "read-only"],
    ["check_chip_identity", "read-only"],
    ["start_repro_experiment", "external-write"],
    ["repro_score", "read-only"],
    ["job_analytics", "read-only"],
    ["estimate_runtime", "read-only"],
    ["route_job", "read-only"],
    ["check_routing_overhead", "read-only"],
    ["encode_search_problem", "read-only"],
    ["estimate_hardware_gates", "read-only"],
    ["get_amplification", "read-only"],
    ["discover_collision_candidates", "read-only"],
    ["encode_collision_problem", "read-only"],
    ["run_search_experiment", "conditional"],
    ["encode_4way_collision", "conditional"],
    ["equality_oracle_search", "conditional"],
    ["find_collision_candidates", "read-only"],
    ["sieve_singmaster_space", "read-only"],
    ["run_parallel_collision_search", "conditional"],
    ["certify_ising_gate_optimality", "read-only"],
    ["verify_stabilizer_circuit", "read-only"],
    ["verify_stabilizer_hardware_result", "read-only"],
    ["analyze_molecule", "read-only"],
    ["plan_quantum_chemistry_run", "read-only"],
    ["recommend_error_mitigation", "read-only"],
    ["estimate_circuit_error_ceiling", "read-only"],
    ["build_forged_circuits", "read-only"],
    ["run_forged_energy", "external-write"],
    ["collect_forged_energy", "read-only"],
  ]),
  superstaq_cloud: freezeMap([
    ["prepare_superstaq_circuit", "local-write"],
    ["list_superstaq_targets", "read-only"],
    ["compile_superstaq_circuit", "external-write"],
  ]),
  classiq_cloud: freezeMap([
    ["prepare_classiq_model", "local-write"],
    ["synthesize_classiq_circuit", "external-write"],
  ]),
  oqc_cloud: freezeMap([
    ["prepare_oqc_task", "local-write"],
    ["query_oqc_service", "read-only"],
    ["submit_oqc_task", "external-write"],
  ]),
});

export const GUARDED_HARDWARE_SERVERS = Object.freeze(new Set(Object.keys(HARDWARE_TOOL_POLICY)));

const QUANTUM_HARDWARE_SIMULATE_ONLY_OPS = new Set([
  "run_search_experiment",
  "encode_4way_collision",
  "equality_oracle_search",
  "run_parallel_collision_search",
]);

const TRANSPILER_LOCAL_MODE_OPS = new Set([
  "ai_routing_tool",
  "ai_linear_function_synthesis_tool",
  "ai_clifford_synthesis_tool",
  "ai_permutation_synthesis_tool",
  "ai_pauli_network_synthesis_tool",
]);

export function classifyHardwareRisk(server, operation, args = {}) {
  if (operation === "close_session") return "read-only";
  if (!GUARDED_HARDWARE_SERVERS.has(server)) return "read-only";
  const serverPolicy = HARDWARE_TOOL_POLICY[server];
  if (!Object.hasOwn(serverPolicy, operation)) {
    // Fail closed for unrecognized tools on a guarded hardware server.
    return "external-write";
  }
  const declared = serverPolicy[operation];
  if (declared !== "conditional") return declared;
  const input = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  if (server === "qiskit_ibm_transpiler" && TRANSPILER_LOCAL_MODE_OPS.has(operation)) {
    return input.local_mode === false ? "external-write" : "read-only";
  }
  if (server === "quantum_hardware") {
    if (operation === "run_vqe") {
      return (input.backend_name ?? "simulator") === "simulator" ? "local-write" : "external-write";
    }
    if (QUANTUM_HARDWARE_SIMULATE_ONLY_OPS.has(operation)) {
      return input.simulate_only === false ? "external-write" : "local-write";
    }
  }
  return "external-write";
}

const POSIX_ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const DANGEROUS_ENV_EXACT = new Set([
  "PATH", "PATHEXT", "HOME", "USERPROFILE", "HOMEPATH", "HOMEDRIVE",
  "SYSTEMROOT", "WINDIR", "COMSPEC", "SHELL", "TERM", "TMP", "TEMP", "TMPDIR",
  "PWD", "OLDPWD", "IFS", "ENV", "BASH_ENV", "CDPATH", "GLOBIGNORE",
  "SHELLOPTS", "BASHOPTS", "FPATH", "ZDOTDIR", "PROMPT_COMMAND", "PS4",
  "EDITOR", "VISUAL", "PAGER", "BROWSER",
  "PERL5OPT", "PERL5LIB", "PERLLIB", "RUBYOPT", "RUBYLIB",
  "JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "JDK_JAVA_OPTIONS", "CLASSPATH",
  "GOFLAGS", "RUSTFLAGS", "CARGO_BUILD_RUSTC_WRAPPER",
  "JULIA_DEPOT_PATH", "JULIA_LOAD_PATH", "JULIA_PROJECT",
  "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "FTP_PROXY",
  "CODEX_HOME", "DSH_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME",
]);
const DANGEROUS_ENV_PREFIXES = [
  "LD_", "DYLD_", "NODE_", "PYTHON", "UV_", "OPENQUANTUM_", "DSH_", "CODEX_", "BASH_FUNC_", "GIT_",
];

export function isSafeCredentialEnvName(name) {
  if (typeof name !== "string" || !POSIX_ENV_NAME.test(name)) return false;
  const upper = name.toUpperCase();
  if (DANGEROUS_ENV_EXACT.has(upper)) return false;
  if (DANGEROUS_ENV_PREFIXES.some(prefix => upper.startsWith(prefix))) return false;
  return true;
}

const SECRET_KEY_PATTERN = /(?:^|_|-)(?:token|api_?key|password|passwd|secret|credential|authorization|config_path|cookie|private_key)s?$/i;
const SAFE_GYM_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const QISKIT_DOCS_HOSTS = new Set(["quantum.cloud.ibm.com", "docs.quantum.ibm.com"]);
const SAFE_DOCS_RELATIVE = /^[A-Za-z0-9][A-Za-z0-9._/@-]{0,511}$/;

function assertNoSecretKeys(value, depth = 0) {
  if (depth > 32) throw new Error("Tool 参数嵌套层级超出限制");
  if (Array.isArray(value)) {
    for (const item of value) assertNoSecretKeys(item, depth + 1);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    const normalized = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
    if (SECRET_KEY_PATTERN.test(normalized)) {
      throw new Error("凭据和账户文件不能放入 Tool 参数，请使用设置页");
    }
    assertNoSecretKeys(child, depth + 1);
  }
}

function assertSafeBoundedInt(value, field, min, max) {
  if (value === undefined || value === null) return;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${field} 超出安全上限（允许整数 ${min}–${max}）`);
  }
}

function assertSafeGymIdentifier(value, field) {
  if (value === undefined || value === null || value === "") return;
  if (
    typeof value !== "string"
    || !SAFE_GYM_NAME.test(value)
    || value.includes("..")
    || value.includes("/")
    || value.includes("\\")
    || value.includes("\0")
  ) {
    throw new Error(`Qiskit Gym ${field} 必须是安全标识符，不能包含路径分隔符或 ..`);
  }
}

export function validateQiskitDocsUrl(url) {
  if (typeof url !== "string" || !url.trim() || url.length > 2048 || url.includes("\0") || /[\r\n\\]/.test(url)) {
    throw new Error("Qiskit 文档地址格式无效");
  }
  const trimmed = url.trim();
  if (/(?:^|\/)\.\.(?:\/|$|\?|#)/.test(trimmed) || /%(?:2e|2f|5c)/i.test(trimmed)) {
    throw new Error("Qiskit 文档路径不能包含目录穿越");
  }
  if (trimmed.includes(":") || trimmed.startsWith("//")) {
    let parsed;
    try { parsed = new URL(trimmed); } catch { throw new Error("Qiskit 文档 URL 无效"); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port !== "" || !QISKIT_DOCS_HOSTS.has(parsed.hostname)) {
      throw new Error("Qiskit 文档只允许访问受信任的官方 HTTPS 文档域名");
    }
    let decodedPath;
    try { decodedPath = decodeURIComponent(parsed.pathname); } catch { throw new Error("Qiskit 文档路径编码无效"); }
    if (decodedPath.includes("..") || decodedPath.includes("\\") || decodedPath.includes("\0")) {
      throw new Error("Qiskit 文档路径不能包含目录穿越");
    }
    return;
  }
  if (trimmed.startsWith("/") || trimmed.startsWith(".") || trimmed.includes("..") || !SAFE_DOCS_RELATIVE.test(trimmed)) {
    throw new Error("Qiskit 文档相对路径无效");
  }
}

export function validateHardwareToolArguments(server, operation, args = {}) {
  if (BLOCKED_ACCOUNT_OPERATIONS.has(operation)) {
    throw new Error("未知操作；账户配置只能通过 OpenQuantum 设置完成");
  }
  if (args !== null && args !== undefined && (typeof args !== "object" || Array.isArray(args))) {
    throw new Error("Tool 参数必须是对象");
  }
  const input = args ?? {};
  assertNoSecretKeys(input);

  // Resource and cost bounds across hardware/cloud MCP operations.
  assertSafeBoundedInt(input.shots, "shots", 1, HARDWARE_LIMITS.maxShots);
  assertSafeBoundedInt(input.max_circuits, "max_circuits", 1, HARDWARE_LIMITS.maxCircuits);
  assertSafeBoundedInt(input.n_runs, "n_runs", 1, HARDWARE_LIMITS.maxReproRuns);
  if (Array.isArray(input.circuits) && input.circuits.length > HARDWARE_LIMITS.maxBatchCircuits) {
    throw new Error(`批量 circuits 数量超出安全上限（最多 ${HARDWARE_LIMITS.maxBatchCircuits} 个）`);
  }
  if (Array.isArray(input.qasm_circuits) && input.qasm_circuits.length > HARDWARE_LIMITS.maxBatchCircuits) {
    throw new Error(`批量 qasm_circuits 数量超出安全上限（最多 ${HARDWARE_LIMITS.maxBatchCircuits} 个）`);
  }
  if (server === "quantum_hardware" && operation === "run_vqe") {
    assertSafeBoundedInt(input.max_iterations, "max_iterations", 1, HARDWARE_LIMITS.maxVqeIterations);
  }

  // Qiskit Gym path traversal, arbitrary file read/delete, and port bounds.
  if (server === "qiskit_gym") {
    assertSafeGymIdentifier(input.model_name, "model_name");
    assertSafeGymIdentifier(input.experiment_name, "experiment_name");
    assertSafeGymIdentifier(input.tensorboard_experiment, "tensorboard_experiment");
    assertSafeGymIdentifier(input.tensorboard_prefix, "tensorboard_prefix");
    if (input.tensorboard_path !== undefined && input.tensorboard_path !== null && input.tensorboard_path !== "") {
      throw new Error("禁止传入自定义 tensorboard_path 路径；请使用受控 experiment_name");
    }
    if (operation === "start_tensorboard_tool") {
      assertSafeBoundedInt(input.port, "port", HARDWARE_LIMITS.minTensorboardPort, HARDWARE_LIMITS.maxTensorboardPort);
    }
    if (operation === "start_training_tool" || operation === "batch_train_environments_tool") {
      assertSafeBoundedInt(input.num_iterations, "num_iterations", 1, HARDWARE_LIMITS.maxGymIterations);
    }
  }

  // Qiskit Docs SSRF / arbitrary scheme & host guard.
  if (server === "qiskit_docs" && operation === "get_page_tool" && input.url !== undefined) {
    validateQiskitDocsUrl(input.url);
  }
}
