// node:stream: only what the backup / off-site code imports (not used in the demo).
const unavailable = () => { throw new Error("Not available in the offline demo"); };
export const Readable = { fromWeb: unavailable, from: unavailable };
export const pipeline = async () => unavailable();
export default { Readable, pipeline };
