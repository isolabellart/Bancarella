// Only retry a part. Never repeat an authorization or restore automatically.
export async function uploadBackup(api, action, credentials, file, headers, progress) {
  const base = "/admin/recovery/upload/";
  const { data: { id, part } } = await api.post(base + action,
    { ...credentials, bytes:file.size }, {headers,timeout:30000});
  if (!id || !Number.isSafeInteger(part) || part<1 || part>1048576) throw Error();
  const auth = {...headers,"X-BC-Upload":id};
  let offset = 0;
  try {
    while (offset < file.size) {
      const end = Math.min(file.size,offset+part);
      for (let attempt=0;;attempt++) {
        progress(offset,file.size,attempt);
        try {
          const {data} = await api.post(base+"part",
            file.slice(offset,end,"application/octet-stream"), {
              timeout:45000,
              headers:{...auth,"X-BC-Offset":String(offset),"Content-Type":"application/octet-stream"}
            });
          if (data.offset !== end) throw new RangeError();
          offset = end;
          break;
        } catch (error) {
          const status = error.response?.status;
          if (attempt>=3 || error instanceof RangeError ||
              (status && ![408,409,502,503,504].includes(status))) throw error;
          await new Promise(resolve=>setTimeout(resolve,750*2**attempt));
        }
      }
    }
  } catch (error) {
    await api.post(base+"cancel",{}, {headers:auth,timeout:5000}).catch(()=>{});
    throw error;
  }
  progress(offset,file.size,0);
  return api.post(base+"finish",{}, {headers:auth,timeout:600000});
}
