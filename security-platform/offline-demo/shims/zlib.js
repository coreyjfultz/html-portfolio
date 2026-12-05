const unavailable = () => { throw new Error("Not available in the offline demo"); };
export const createGzip = unavailable, createGunzip = unavailable, gzipSync = unavailable, gunzipSync = unavailable;
export default { createGzip, createGunzip, gzipSync, gunzipSync };
