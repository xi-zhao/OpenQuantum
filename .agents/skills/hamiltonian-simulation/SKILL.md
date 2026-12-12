---
name: hamiltonian-simulation
description: 使用开源 Qiskit 对实 Pauli 哈密顿量构建 Trotter-Suzuki 或 qDrift 演化电路，计算态矢量、资源与可选独立误差对照；解释确定性与随机公式的适用边界。
---

# 哈密顿量演化

<!-- BEGIN NATIVE SDK ACCESS -->
## 原生 SDK 路径

本能力同时支持 **Qiskit 的原生公开 API**。用户需要 QuantumCircuit、自定义指令、Hamiltonian、演化合成与量子信息对象 时，由 Agent 在固定依赖环境中编写和运行任务代码，不限于下文便捷 Tool 的预设模型。

使用 `node scripts/sdk-access.mjs inspect hamiltonian-simulation` 定位环境，按[完整 SDK 工作流](../quantum-sdk-workbench/references/workflow.md)执行。模块导航：`qiskit`；导航不是 API 白名单。

下文关于模型、门集、输入与预算的限制描述便捷 Tool 的合同；原生 SDK 另受上游版本、可选依赖、宿主资源与用户授权约束。已禁用或被拒绝的动作不能借代码路径绕过。执行状态和科研验收分别报告。
<!-- END NATIVE SDK ACCESS -->


相近入口、后端准备与位序差异按[共同选择说明](../../../docs/integrations/CAPABILITY_SELECTION.md)判断。

用于时间无关 Hermitian 哈密顿量的门模型演化、产品公式选择和精度/深度比较。
先确认实系数 Pauli 项、时间与单位（hbar=1）、初态、方法和步数。
Pauli 最左字符与返回态矢量的最高位均是 q0，电路 wire q[0] 对应同一物理量子位。
接受负时间、恒等项和重复项；重复项求和，恒等项作为精确全局相位。

调用 `simulate_hamiltonian`：

- `method=trotter`：`order=1` 或正偶数，默认 2；`steps` 是确切时间片数。保持项首次出现顺序。
- `method=qdrift`：`steps` 是确切抽样次数，`seed` 默认 0。按非恒等项系数绝对值抽样，保留系数符号。
- 默认返回 OpenQASM 3、电路资源和态矢量；`outputMode=circuit` 只构建电路。任意复初态使用归一化的 [实部, 虚部] 数组；电路本身仅包含演化，不含初态制备。
- `referenceMode=auto|required|skip` 控制独立 NumPy/SciPy 完整酉矩阵对照。auto 仅在不超过 6 qubits 时运行；required 尝试用户指定规模，skip 明确不计算。参考规模不限制主计算。

Trotter 比较同一 Hamiltonian/time 下不同步数和阶数的 Frobenius、谱范数误差及深度。
qDrift 是单次随机电路：比较多种 seed 的分布，不能将单条轨迹的误差当作平均通道误差界，
不能承诺单次误差随步数单调下降。步数或阶数不构成目标误差保证；不宣称量子加速。

Python 计算进程隔离由本地 MCP Server 提供，Harness MCP Client 注册 Tool。
运行前通过已有终端 Tool 执行 `npm run capability:hamiltonian:setup`，显式准备固定的开放依赖；
计算 Tool 不安装、不联网、不写结果文件。缺失或过期环境显式报错。
通过 `execution` 独立配置运行资源。用户决定规模，稠密内存成本须结合实际资源解释。
输出 `scientificValidation=observations_available`。独立 JS Validator 与只读原始请求的 Python
参考复核范数、态保真度、完整酉误差、门序列和资源、Trotter 加密步数的误差界，以及同机 qDrift seed。
参考用位索引 Pauli 矩阵和谱分解，不导入 Tool bridge 或 Qiskit；自动稠密参考仍遵循上述规模边界。
Trotter 在 N、2N、4N 上没有分辨出稳定渐近区时，经验收敛阶为 `not_checked`；不承诺单次 qDrift
轨迹收敛。缺少参考条件的检查也保持 `not_checked`，不把环境缺失当成通过。

本能力为 **L3**：执行期仍只给 observations，`provenance.complete=not_checked`；
Harness Materializer 原子保存并重读证据后再次调用独立 Validator，由 central Acceptance Builder 派生验收。
固定案例、失败路径、数值容差和独立复跑命令见[验证记录](evals/README.md)。

这是 MIT 算法的开源适配；没有调用 UnitaryLab 模拟器或宣称集成整个算法库。
来源、复跑示例和差异见[集成说明](../../../docs/integrations/UNITARYLAB_OPEN_ADAPTATION.md)。

## 可回放科学验收

版本化 Profile `pauli-evolution-reference-audit@1.0.0` 的验收范围：不超过 6 量子位、64 个输入项、1024 步；Trotter 阶数 1/2/4 或 qDrift，要求 statevector 与稠密参考。
这些边界只限制科学验收，不限制原计算 Tool。范围外结果保留执行期 observations。
完整调用包含 Host 后置证据保存，副作用为 `workspace-write`，MCP `readOnlyHint=false`。
证据位于 `results/openquantum/hamiltonian-simulation/`，包括输入、Artifact、Result Package、
中央 Acceptance Report 和确定性可读报告；Session 日志保存可回放的 Result Commit。
缺失或不兼容的独立参考产生 conditional，数值不一致产生 failed，证据字节篡改阻止发布验收。
`reproductionProfiles: []`，不宣称另行完成独立科学复现。
DSH 具备上述 Harness 会话物化与 central Acceptance 链；Codex 目前仅复用计算与执行期独立 observations（`provenance.complete=not_checked`），不具备该会话验收链，不得宣称已生成 Acceptance Report。
