import { spawn } from "node:child_process";

// An explicit setup command, with visible progress and cancellation forwarded
// to its owned process tree. This never runs as a calculation fallback.
export function runSetupCommand(
  command,
  args,
  { cwd, env = process.env, capture = false, signal, onOutput, timeoutMs = 1_800_000 } = {},
  { platform = process.platform } = {},
) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
      detached: platform !== "win32",
      windowsHide: true,
    });
    let failure;
    let cleanupFailure;
    let cleanup;
    let exited = false;
    let settled = false;
    let output = "";
    let escalation;

    const closeOwnedPipes = () => {
      child.stdout?.destroy();
      child.stderr?.destroy();
    };
    const stop = sig => {
      if (!child.pid) return;
      if (platform === "win32") {
        if (cleanup) return;
        if (!exited) {
          cleanup = new Promise(done => {
            let finished = false;
            const finish = error => {
              if (finished) return;
              finished = true;
              clearTimeout(taskkillTimeout);
              if (error) {
                cleanupFailure ??= new Error("Failed to stop the SDK setup process tree", { cause: error });
                if (!exited) {
                  try { child.kill("SIGKILL"); } catch { /* Already exited. */ }
                }
                closeOwnedPipes();
              }
              done();
            };
            const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
              stdio: "ignore",
              windowsHide: true,
            });
            const taskkillTimeout = setTimeout(() => {
              try { killer.kill("SIGKILL"); } catch { /* Already exited. */ }
              finish(new Error("taskkill timed out"));
            }, 5000);
            killer.once("error", error => finish(error));
            killer.once("close", (code, killSignal) => {
              finish(code !== 0 || killSignal !== null ? new Error(`taskkill exited with ${killSignal || code}`) : null);
            });
          });
        } else if (failure) {
          // taskkill cannot safely address a root PID after it exits. Release
          // captured pipes and fail explicitly rather than killing a reused PID.
          cleanupFailure ??= new Error("The Windows setup process exited; descendant termination could not be confirmed");
          cleanup = Promise.resolve();
          closeOwnedPipes();
        }
      } else {
        try { process.kill(-child.pid, sig); }
        catch (error) {
          if (error.code !== "ESRCH" && (!cleanupFailure || cleanupFailure.code === "EPERM")) {
            cleanupFailure = error;
          }
        }
      }
    };
    const cancel = () => {
      failure ??= new Error("SDK setup cancelled; retry the same setup command");
      stop("SIGTERM");
      if (platform !== "win32" && !exited && child.pid) {
        escalation ??= setTimeout(() => {
          escalation = undefined;
          stop("SIGKILL");
        }, 5000);
      }
    };
    process.once("SIGINT", cancel); process.once("SIGTERM", cancel);
    signal?.addEventListener("abort", cancel, { once: true });
    const deadline = setTimeout(() => { failure ??= new Error("SDK setup timed out"); cancel(); }, timeoutMs);
    const clearHandlers = () => {
      clearTimeout(deadline);
      clearTimeout(escalation);
      escalation = undefined;
      process.removeListener("SIGINT", cancel); process.removeListener("SIGTERM", cancel);
      signal?.removeEventListener("abort", cancel);
    };
    child.stdout?.on("data", bytes => {
      onOutput?.(bytes.toString());
      output += bytes;
      if (Buffer.byteLength(output) > 8 * 1024 * 1024) { failure ??= new Error("SDK setup output exceeds capture budget"); cancel(); }
    });
    child.stderr?.on("data", bytes => onOutput?.(bytes.toString()));
    // A descendant can keep inherited pipes open after the direct child exits.
    // Reap the owned group on exit so close cannot wait until the deadline.
    child.once("exit", () => {
      exited = true;
      clearTimeout(escalation);
      escalation = undefined;
      if (platform !== "win32") stop("SIGKILL");
    });
    child.once("error", error => {
      if (settled) return;
      settled = true;
      clearHandlers();
      reject(error);
    });
    child.once("close", async (code, closeSignal) => {
      // The direct child can exit before a stubborn build subprocess. Never
      // cancel escalation while leaving descendants of our owned group alive.
      if (platform !== "win32") stop("SIGKILL");
      clearHandlers();
      await cleanup;
      if (settled) return;
      settled = true;
      if (platform !== "win32" && cleanupFailure?.code === "EPERM" && child.pid) {
        try {
          process.kill(-child.pid, 0);
        } catch (error) {
          if (error.code === "ESRCH") cleanupFailure = undefined;
        }
      }
      if (cleanupFailure) {
        reject(new AggregateError([failure, cleanupFailure].filter(Boolean), `SDK setup cleanup failed: ${cleanupFailure.message}`));
      } else if (failure || code !== 0) {
        reject(failure ?? new Error(`SDK setup failed: ${command} (${closeSignal || code})`));
      } else {
        resolve(output.trim());
      }
    });
  });
}
