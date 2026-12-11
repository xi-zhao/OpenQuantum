# qBraid 转换的独立观测

从仓库根目录运行固定案例与单元测试。评估只使用 Node.js 和仓库已锁定的 JavaScript 依赖。

```sh
node .agents/skills/qbraid-conversion/evals/run-evals.mjs
node --test .agents/skills/qbraid-conversion/test/*.test.mjs
```

## 输入和判据

`fixtures/` 内四份 `{request, result}` 来自本机调用 `convert_qbraid_circuit`。固定环境为 qBraid 0.12.2、Qiskit 2.5.2、Cirq 1.6.1，依赖锁摘要见 `capability.yaml`。输入依次在 q0 上施加 H、以 q0 控制 q1 的 CX，并在 q1 上旋转 RZ(π/3)。三量子位的两种转换方向都保留空闲的 q2。另两份记录保留调用者显式跳过参考以及七量子位时 SDK 实际完成参考的结果。

`cases.mjs` 从这些记录构造可审阅的反例。`suite.json` 固定每项应失败或应保持未检查的 observation，其余检查应通过。`provenance.complete` 对所有案例均为 `not_checked`。`evidence.json` 保存案例输入摘要、实测等价性状态和失败项。清单固定两个 JSON 文件的 SHA-256。

Validator 分别从请求和 QASM 重建以 q0 为最低有效位的完整矩阵。它计算 $|\mathrm{Tr}(U_{\rm req}^{\dagger}U_{\rm qasm})|/2^n$，并用迹的相位对齐两矩阵，检查最大元素偏差 ≤ 1e-8。受控门的第一个操作数是控制位。位序和 QASM 门语义可对照 [Qiskit 位序文档](https://quantum.cloud.ibm.com/docs/en/qiskit/bit-ordering) 与 [固定版本的 qelib1](https://github.com/Qiskit/qiskit/blob/2.5.2/qiskit/qasm/libs/qelib1.inc)。

SDK 的 `maxUnitaryDeviation` 覆盖中间 SDK 矩阵及导出文本。独立重算能验证它至少覆盖导出误差，比较时给浮点舍入留 1e-12 余量。固定案例同时覆盖中间矩阵偏差可能更大、导出偏差被低报及等价标志与偏差相互矛盾三种情况。

解析器读取一个 `qreg q[n]`、精确的 `q[i]` 操作数和受支持的酉门。参数支持十进制、科学计数、`pi`、加减乘除和括号。测量、复位、其他寄存器、未知操作及语法错误产生失败项。稠密重算覆盖 1 到 6 个量子位。`skip` 和超界记录的矩阵检查为 `not_checked`。L2 的 Tool 结果保留原有转换字段，并附带 `validation` 和 `scientificValidation=observations_available`。

已准备本地冻结 SDK 时可重跑双向 MCP 转换，覆盖全部输入门、空电路、空闲线、跳过参考和无效请求。

```sh
OPENQUANTUM_REAL_INTEROP=1 node --test --test-name-pattern='^qBraid:' tests/interop-live.test.mjs
```
