export async function probeModule(url, { fetchImpl = fetch, timeout = 1500, json = false } = {}) {
  try {
    const result = await fetchImpl(url, { signal: AbortSignal.timeout(timeout) });
    if (!result.ok) {
      await result.body?.cancel();
      return { running: null, phase: "unknown", error: `服务响应异常（${result.status}）` };
    }
    const detail = json ? await result.json() : null;
    if (!json) await result.body?.cancel();
    return { running: true, phase: "running", detail };
  } catch (error) {
    if (error.cause?.code === "ECONNREFUSED" || error.code === "ECONNREFUSED") return { running: false, phase: "stopped" };
    return { running: null, phase: "unknown", error: "服务暂未响应，请稍后重试" };
  }
}
