// Fixed loopback only. No package-supplied URLs or redirects.
export async function probeRelease(item, port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  const signal = AbortSignal.timeout(8000);
  const get = async (path) => {
    const response = await fetch("http://127.0.0.1:" + port + path, {
      signal,
      redirect: "error",
      cache: "no-store",
    });
    if (response.status !== 200) throw Error("Probe failed");
    return response;
  };
  if ((await (await get("/api/health")).json()).ok !== true) return false;
  if (item.id === "web") {
    const page = await (await get("/admin")).text();
    const refs = [
      ...item.files
        .get("index.html")
        .matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g),
    ];
    if (!refs.length || !refs.every(([, asset]) => page.includes("/" + asset)))
      return false;
    for (const [asset, body] of item.files) {
      if (
        asset !== "index.html" &&
        (await (await get("/" + asset)).text()) !== body
      )
        return false;
    }
  }
  return true;
}
